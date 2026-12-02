<?php

/**
 * Isolated Transter E2E.
 *
 * Run only through the local wpcli container with HF_TRANSTER_TEST_MODE=1.
 * The integration code stays real; only its HTTP boundary is simulated.
 */

putenv('HF_TRANSTER_TEST_MODE=1');
require_once __DIR__ . '/fixtures/transter-simulator.php';

function hf_transter_e2e_assert($condition, $message) {
    if (! $condition) {
        throw new RuntimeException('FAIL: ' . $message);
    }
}

function hf_transter_e2e_meta($order, $key) {
    return function_exists('hf_transter_get_meta')
        ? hf_transter_get_meta($order, $key)
        : $order->get_meta($key, true);
}

function hf_transter_e2e_cleanup_actions($order_id) {
    if (! $order_id || ! function_exists('as_unschedule_all_actions')) {
        return;
    }
    foreach (array('hf_transter_send_order_action', 'hf_transter_sync_order_action', 'hf_transter_cancel_order_action') as $hook) {
        as_unschedule_all_actions($hook, array($order_id), HF_TRANSTER_ACTION_GROUP);
    }
}

$simulator = new HF_Transter_Test_Simulator();
$mail_count = 0;
$real_http_calls = 0;
$create_calls = 0;

add_filter('hf_transter_settings', static function ($settings) {
    $settings['enabled'] = true;
    $settings['email'] = 'simulator@example.invalid';
    $settings['password'] = 'not-a-production-secret';
    $settings['auto_sync'] = true;
    $settings['sync_interval'] = 30;
    $settings['tracking_notifications'] = true;
    $settings['validate_skus'] = true;
    $settings['transport_map'] = 'flat_rate:3=Next Day|Next Day';
    return $settings;
}, 99, 1);

$transport_callback = static function ($response, $method, $payload, $endpoint) use ($simulator, &$create_calls) {
    if (! isset($payload['modelo'])) {
        $create_calls++;
    }
    return $simulator->transport($response, $method, $payload, $endpoint);
};
add_filter('hf_transter_test_transport', $transport_callback, 10, 4);

add_filter('pre_http_request', static function ($pre, $args, $url) use (&$real_http_calls) {
    if (stripos((string) $url, 'transter.com.ar') !== false) {
        $real_http_calls++;
        throw new RuntimeException('FAIL: el E2E intentó llegar al endpoint real de Transter.');
    }
    return $pre;
}, 10, 3);

add_filter('pre_wp_mail', static function ($pre, $atts) use (&$mail_count) {
    $mail_count++;
    return true;
}, 10, 2);

$product_id = 0;
$order_id = 0;
$reject_product_id = 0;
$reject_order_id = 0;

try {
    $product = new WC_Product_Simple();
    $product->set_name('HF Transter E2E Fixture');
    $product->set_sku('HF-E2E-TRACKING-001');
    $product->set_regular_price('100');
    $product->set_status('private');
    $product_id = $product->save();
    hf_transter_e2e_assert($product_id > 0, 'Debe crear el producto fixture en WooCommerce local.');

    $order = wc_create_order(array('customer_id' => 0));
    $order_id = $order->get_id();
    hf_transter_e2e_assert($order_id > 0, 'Debe crear el pedido fixture en WooCommerce local.');
    $order->add_product(wc_get_product($product_id), 1);
    $shipping = new WC_Order_Item_Shipping();
    $shipping->set_method_title('Next Day');
    $shipping->set_method_id('flat_rate');
    if (method_exists($shipping, 'set_instance_id')) {
        $shipping->set_instance_id(3);
    }
    $shipping->set_total(0);
    $order->add_item($shipping);
    $order->set_address(array(
        'first_name' => 'Fixture',
        'last_name' => 'Transter',
        'email' => 'fixture@example.invalid',
        'phone' => '1100000000',
        'address_1' => 'Calle de prueba 123',
        'city' => 'CABA',
        'state' => 'C',
        'postcode' => '1000',
        'country' => 'AR',
    ), 'shipping');
    $order->set_address(array(
        'first_name' => 'Fixture',
        'last_name' => 'Transter',
        'email' => 'fixture@example.invalid',
        'phone' => '1100000000',
    ), 'billing');
    $order->set_customer_note('HF_TRANSTER_E2E');
    $order->calculate_totals(false);
    $order->save();

    $sent = hf_transter_send_order($order_id, false, false);
    hf_transter_e2e_assert($sent === true, 'El flujo real debe aceptar la creación simulada.');
    $order = wc_get_order($order_id);
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_REMOTE_ID_META) === 'SIM-REMOTE-001', 'Debe persistir el identificador devuelto por Transter, no solo el ID local.');
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_SENT_AT_META) !== '', 'Debe persistir la marca de envío.');
    hf_transter_e2e_assert($create_calls === 1, 'Debe existir una sola creación simulada.');

    if (function_exists('as_has_scheduled_action')) {
        $scheduled_ids = function_exists('as_get_scheduled_actions')
            ? as_get_scheduled_actions(array('hook' => 'hf_transter_sync_order_action', 'args' => array($order_id), 'group' => HF_TRANSTER_ACTION_GROUP, 'status' => 'pending'), 'ids')
            : array();
        hf_transter_e2e_assert(count($scheduled_ids) > 0, 'Debe programar la sincronización en Action Scheduler. Diagnóstico: ' . wp_json_encode(array('has' => as_has_scheduled_action('hf_transter_sync_order_action', array($order_id), HF_TRANSTER_ACTION_GROUP), 'ids' => $scheduled_ids, 'order_id' => $order_id)));
    }

    $simulator->queue_get_order(array('code' => 200, 'id' => 'SIM-REMOTE-001', 'estado' => array('code' => 'processing', 'txt' => 'En preparación')));
    $first_sync = hf_transter_sync_order($order_id, false, false, false);
    hf_transter_e2e_assert(is_array($first_sync), 'Debe sincronizar una orden sin tracking.');
    $order = wc_get_order($order_id);
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_EXTERNAL_TRACKING_META) === '', 'Una respuesta sin tracking debe dejar el estado pendiente.');

    $simulator->queue_get_order(array(
        'code' => 200,
        'id' => 'SIM-REMOTE-001',
        'estado' => array('code' => 'in_transit', 'txt' => 'En tránsito'),
        'external_tracking' => 'SIM-TRACK-001',
        'external_courier' => 'Transter',
        'tracking_url' => 'https://www.transter.com.ar/seguimiento-de-pedidos/',
    ));
    $second_sync = hf_transter_sync_order($order_id, false, false);
    hf_transter_e2e_assert(is_array($second_sync), 'Debe sincronizar tracking y courier.');
    $order = wc_get_order($order_id);
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_EXTERNAL_TRACKING_META) === 'SIM-TRACK-001', 'Debe persistir el tracking simulado.');
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_EXTERNAL_COURIER_META) === 'Transter', 'Debe persistir el courier simulado.');
    hf_transter_e2e_assert(hf_transter_verified_tracking_url($order) === 'https://www.transter.com.ar/seguimiento-de-pedidos/', 'Debe aceptar únicamente el portal oficial verificado.');
    hf_transter_e2e_assert($mail_count === 1, 'Debe capturar una sola notificación de tracking.');

    ob_start();
    hf_transter_render_order_label_field($order);
    $admin_html = ob_get_clean();
    hf_transter_e2e_assert(strpos($admin_html, 'SIM-TRACK-001') !== false, 'Administración debe mostrar el tracking.');
    hf_transter_e2e_assert(strpos($admin_html, 'Actualizar seguimiento de Transter') !== false, 'Administración debe mostrar la acción manual protegida.');

    ob_start();
    hf_transter_render_customer_tracking($order);
    $account_html = ob_get_clean();
    hf_transter_e2e_assert(strpos($account_html, 'SIM-TRACK-001') !== false, 'Mi cuenta debe mostrar el tracking.');
    hf_transter_e2e_assert(strpos($account_html, 'seguimiento-de-pedidos') !== false, 'Mi cuenta debe mostrar el enlace oficial.');

    $simulator->queue_get_order(array('code' => 200, 'id' => 'SIM-REMOTE-001', 'estado' => array('code' => 'in_transit', 'txt' => 'En tránsito')));
    hf_transter_sync_order($order_id, false, false);
    $order = wc_get_order($order_id);
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_EXTERNAL_TRACKING_META) === 'SIM-TRACK-001', 'Tracking válido nunca debe ser sobrescrito por una respuesta vacía.');
    hf_transter_e2e_assert($mail_count === 1, 'Una sincronización repetida no debe duplicar la notificación.');

    $unsafe_url = hf_transter_parse_order_data(array('ok' => true, 'body' => array(
        'id' => 'SIM-REMOTE-001',
        'external_tracking' => 'SIM-TRACK-001',
        'external_courier' => 'Transter',
        'tracking_url' => 'https://evil.example.invalid/track',
    )));
    hf_transter_e2e_assert($unsafe_url['tracking_url'] === '', 'Una URL HTTPS no verificada debe rechazarse.');

    $legacy_order = wc_get_order($order_id);
    $legacy_order->update_meta_data('_hf_transter_external_tracking', 'LEGACY-TRACK-001');
    $legacy_order->delete_meta_data(HF_TRANSTER_EXTERNAL_TRACKING_META);
    hf_transter_e2e_assert(hf_transter_e2e_meta($legacy_order, HF_TRANSTER_EXTERNAL_TRACKING_META) === 'LEGACY-TRACK-001', 'Debe leer metadatos históricos.');

    $reject_product = new WC_Product_Simple();
    $reject_product->set_name('HF Transter Reject Fixture');
    $reject_product->set_sku('TEST-DUX-001');
    $reject_product->set_regular_price('100');
    $reject_product->set_status('private');
    $reject_product_id = $reject_product->save();
    $reject_order = wc_create_order(array('customer_id' => 0));
    $reject_order_id = $reject_order->get_id();
    $reject_order->add_product(wc_get_product($reject_product_id), 1);
    $reject_shipping = new WC_Order_Item_Shipping();
    $reject_shipping->set_method_title('Next Day');
    $reject_shipping->set_method_id('flat_rate');
    if (method_exists($reject_shipping, 'set_instance_id')) {
        $reject_shipping->set_instance_id(3);
    }
    $reject_shipping->set_total(0);
    $reject_order->add_item($reject_shipping);
    $reject_order->set_address(array('first_name' => 'Reject', 'last_name' => 'Fixture', 'email' => 'reject@example.invalid', 'address_1' => 'Calle 1', 'city' => 'CABA', 'state' => 'C', 'postcode' => '1000', 'country' => 'AR'), 'shipping');
    $reject_order->calculate_totals(false);
    $reject_order->save();
    $simulator->set_sku_response('TEST-DUX-001', array('code' => 508, 'message' => 'SKU inexistente'));
    $reject_sent = hf_transter_send_order($reject_order_id, false, false);
    hf_transter_e2e_assert($reject_sent === false, 'TEST-DUX-001 debe ser rechazado por el simulador.');
    $reject_order = wc_get_order($reject_order_id);
    hf_transter_e2e_assert(hf_transter_e2e_meta($reject_order, HF_TRANSTER_REMOTE_ID_META) === '', 'Un SKU rechazado no debe guardar identificador remoto.');
    hf_transter_e2e_assert($create_calls === 1, 'Un SKU rechazado no debe intentar crear la orden.');

    $simulator->queue_get_order_error('simulated timeout');
    $timeout_result = hf_transter_sync_order($order_id, false, false, false);
    hf_transter_e2e_assert($timeout_result === false, 'Timeout simulado debe fallar sin borrar tracking.');
    $order = wc_get_order($order_id);
    hf_transter_e2e_assert(hf_transter_e2e_meta($order, HF_TRANSTER_EXTERNAL_TRACKING_META) === 'SIM-TRACK-001', 'Un timeout no debe borrar tracking.');

    $simulator->queue_get_order_raw('{invalid-json', 200);
    $invalid_result = hf_transter_sync_order($order_id, false, false, false);
    hf_transter_e2e_assert($invalid_result === false, 'JSON inválido debe quedar como error controlado.');

    remove_filter('hf_transter_test_transport', $transport_callback, 10);
    $missing_transport = hf_transter_request('POST', array('modelo' => 'GetOrden'));
    hf_transter_e2e_assert($missing_transport['transport_error'] === true, 'Sin simulador registrado, test mode debe bloquearse sin fallback de red.');

    hf_transter_e2e_assert($real_http_calls === 0, 'No se realizaron solicitudes HTTP reales durante el E2E.');
    hf_transter_e2e_assert($simulator->external_http_calls() === 0, 'El simulador no tiene acceso a HTTP externo.');
    echo "Transter safe E2E: OK\n";
    echo "created_simulated_orders=1\n";
    echo "real_external_writes=0\n";
    echo "real_external_http_calls={$real_http_calls}\n";
    echo "captured_tracking_notifications={$mail_count}\n";
} finally {
    if ($reject_order_id) {
        hf_transter_e2e_cleanup_actions($reject_order_id);
        wp_delete_post($reject_order_id, true);
    }
    if ($reject_product_id) {
        wp_delete_post($reject_product_id, true);
    }
    if ($order_id) {
        hf_transter_e2e_cleanup_actions($order_id);
        wp_delete_post($order_id, true);
    }
    if ($product_id) {
        wp_delete_post($product_id, true);
    }
}
