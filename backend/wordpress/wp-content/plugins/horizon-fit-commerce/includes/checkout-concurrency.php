<?php
/**
 * Serialize Store API checkout attempts for a single WooCommerce cart session.
 * Woo reserves stock atomically across different carts, but the same cart can
 * otherwise enter a payment gateway twice for one order.
 */

defined('ABSPATH') || exit;

function hf_checkout_session_id($request) {
    $token = (string) $request->get_header('Cart-Token');
    $token_utils = 'Automattic\\WooCommerce\\StoreApi\\Utilities\\CartTokenUtils';
    if ($token && class_exists($token_utils) && $token_utils::validate_cart_token($token)) {
        $payload = $token_utils::get_cart_token_payload($token);
        return (string) ($payload['user_id'] ?? '');
    }

    // Native Woo checkout clients can use a cookie and nonce instead of a cart token.
    if (function_exists('wc_load_cart')) {
        wc_load_cart();
    }
    return WC()->session ? (string) WC()->session->get_customer_id() : '';
}

function hf_checkout_marker_key($request, $session_hash) {
    $attempt = sanitize_text_field((string) $request->get_header('X-HF-Checkout-Attempt'));
    if ($attempt === '') {
        return 'hf_checkout_attempt_' . $session_hash;
    }

    return 'hf_checkout_attempt_' . $session_hash . '_' . substr(hash('sha256', $attempt), 0, 32);
}

function hf_checkout_release_lock() {
    if (empty($GLOBALS['hf_checkout_lock_name'])) {
        return;
    }
    global $wpdb;
    $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $GLOBALS['hf_checkout_lock_name']));
    unset($GLOBALS['hf_checkout_lock_name']);
}

add_filter('rest_request_before_callbacks', function ($response, $handler, $request) {
    if (is_wp_error($response) || $request->get_method() !== 'POST' ||
        ! preg_match('#^/wc/store/v1/checkout(?:/[0-9]+)?/?$#', $request->get_route())) {
        return $response;
    }

    $session_id = hf_checkout_session_id($request);
    if ($session_id === '') {
        return new WP_Error('hf_checkout_session_required', 'Actualizá el checkout para recuperar tu carrito antes de pagar.', ['status' => 409]);
    }

    global $wpdb;
    $session_hash = hash('sha256', $session_id);
    $lock_name = 'hfco_' . substr($session_hash, 0, 52);
    $locked = $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 0)', $lock_name));
    if ((string) $locked !== '1') {
        return new WP_Error('hf_checkout_in_progress', 'Ya hay un intento de pago en curso para este carrito. Esperá y revisá el pedido antes de volver a pagar.', ['status' => 409]);
    }
    $GLOBALS['hf_checkout_lock_name'] = $lock_name;
    add_action('shutdown', 'hf_checkout_release_lock', PHP_INT_MAX);

    // Load the cart only after acquiring the lock; Woo will reuse this session
    // when its own checkout callback starts.
    wc_load_cart();
    $cart_hash = WC()->cart ? WC()->cart->get_cart_hash() : '';
    $marker_key = hf_checkout_marker_key($request, $session_hash);
    $previous = get_transient($marker_key);
    if (is_array($previous) && $cart_hash !== '' && ($previous['cart_hash'] ?? '') === $cart_hash) {
        $state = $previous['state'] ?? '';
        $order_id = (int) ($previous['order_id'] ?? 0);
        $order = $order_id ? wc_get_order($order_id) : false;
        $same_order = $order && $order->has_cart_hash($cart_hash);
        if ($same_order && $order->is_paid()) {
            $state = 'completed';
        }
        if ($same_order && $order->has_status(['cancelled', 'failed'])) {
            delete_transient($marker_key);
        } elseif ($state === 'completed' || $state === 'awaiting_payment' || $state === 'needs_review' || $state === 'processing' || $state === 'payment_started') {
            hf_checkout_release_lock();
            $message = $state === 'completed'
                ? 'Este carrito ya generó un pedido pagado. Revisá tu pedido antes de comprar otra vez.'
                : 'Este carrito ya tiene un pago iniciado o pendiente. Revisá el pedido antes de volver a pagar.';
            return new WP_Error('hf_checkout_existing_attempt', $message, [
                'status' => 409,
                'order_id' => $order_id,
                'order_number' => $order ? $order->get_order_number() : '',
                'order_key' => $order ? $order->get_order_key() : '',
            ]);
        }
    }

    $GLOBALS['hf_checkout_marker_key'] = $marker_key;
    set_transient($marker_key, [
        'cart_hash' => $cart_hash,
        'state' => 'processing',
        'order_id' => 0,
        'started_at' => time(),
    ], 2 * DAY_IN_SECONDS);
    return $response;
}, 10, 3);

add_action('woocommerce_rest_checkout_process_payment_with_context', function ($context) {
    if (empty($GLOBALS['hf_checkout_marker_key'])) {
        return;
    }
    $key = $GLOBALS['hf_checkout_marker_key'];
    $marker = get_transient($key);
    if (! is_array($marker)) {
        return;
    }
    $marker['state'] = 'payment_started';
    $marker['order_id'] = (int) $context->order->get_id();
    set_transient($key, $marker, 2 * DAY_IN_SECONDS);
}, 1);

add_filter('rest_request_after_callbacks', function ($response, $handler, $request) {
    if (empty($GLOBALS['hf_checkout_lock_name']) || empty($GLOBALS['hf_checkout_marker_key'])) {
        return $response;
    }

    $marker_key = $GLOBALS['hf_checkout_marker_key'];
    $marker = get_transient($marker_key);
    if (! is_array($marker)) {
        $marker = [];
    }
    $data = $response instanceof WP_REST_Response ? $response->get_data() : [];
    $status = $response instanceof WP_REST_Response ? $response->get_status() :
        (is_wp_error($response) ? (int) ($response->get_error_data()['status'] ?? 500) : 500);
    $order_id = (int) ($data['order_id'] ?? 0);
    if (! $order_id && WC()->session) {
        $order_id = (int) WC()->session->get('store_api_draft_order', 0);
    }
    $order = $order_id ? wc_get_order($order_id) : false;
    $payment_status = (string) ($data['payment_result']['payment_status'] ?? '');
    $marker['order_id'] = $order_id;

    if ($order && $order->is_paid()) {
        $marker['state'] = 'completed';
    } elseif ($status < 400 && $payment_status === 'success') {
        $marker['state'] = 'awaiting_payment';
    } elseif ($status < 400 && $payment_status === 'pending') {
        $marker['state'] = 'needs_review';
    } elseif ($status < 500 && $order && $order->has_status(['cancelled', 'failed', 'checkout-draft'])) {
        delete_transient($marker_key);
    } elseif ($status < 500 && ($marker['state'] ?? '') !== 'payment_started') {
        delete_transient($marker_key);
    } else {
        // An unexpected response may hide an accepted payment. Require review.
        $marker['state'] = 'needs_review';
    }

    if (get_transient($marker_key) !== false) {
        set_transient($marker_key, $marker, 2 * DAY_IN_SECONDS);
    }
    unset($GLOBALS['hf_checkout_marker_key']);
    hf_checkout_release_lock();
    return $response;
}, 10, 3);
