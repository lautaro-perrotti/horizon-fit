<?php
/**
 * Payment method and installment analytics for Horizon Fit.
 *
 * Keeps the report inside the existing custom plugin so it works with the
 * payment metadata already stored by Payway and Mercado Pago.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action( 'admin_menu', 'hf_register_payment_analytics_page', 40 );
add_action( 'admin_init', 'hf_handle_payment_analytics_export' );
add_action( 'admin_enqueue_scripts', 'hf_enqueue_overview_payment_charts' );
add_action( 'wp_ajax_hf_overview_payment_charts', 'hf_ajax_overview_payment_charts' );

/** Add payment charts to the existing WooCommerce Analytics overview. */
function hf_enqueue_overview_payment_charts() {
	if ( ! current_user_can( 'manage_woocommerce' ) ) {
		return;
	}
	$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';
	$path = isset( $_GET['path'] ) ? sanitize_text_field( wp_unslash( $_GET['path'] ) ) : '';
	if ( 'wc-admin' !== $page || '/analytics/overview' !== $path ) {
		return;
	}

	wp_enqueue_script( 'hf-overview-payment-charts', HF_COMMERCE_URL . 'assets/overview-payment-charts-20261203.js', array(), '20261203-10', true );
	wp_add_inline_script( 'hf-overview-payment-charts', 'window.hfOverviewPaymentCharts = ' . wp_json_encode( array(
		'ajaxUrl' => admin_url( 'admin-ajax.php' ),
		'nonce' => wp_create_nonce( 'hf_overview_payment_charts' ),
		'reportUrl' => admin_url( 'admin.php?page=hf-payment-analytics' ),
		'today' => current_time( 'Y-m-d' ),
		'monthStart' => wp_date( 'Y-m-01', current_time( 'timestamp' ) ),
		'yearStart' => wp_date( 'Y-01-01', current_time( 'timestamp' ) ),
	) ) . ';', 'before' );
	wp_enqueue_style( 'hf-overview-payment-charts', HF_COMMERCE_URL . 'assets/overview-payment-charts-20261203.css', array(), '20261203-10' );
}

/** Return aggregated real order data; never expose customer or card data. */
function hf_ajax_overview_payment_charts() {
	if ( ! current_user_can( 'manage_woocommerce' ) ) {
		wp_send_json_error( array( 'message' => 'Sin permisos.' ), 403 );
	}
	check_ajax_referer( 'hf_overview_payment_charts', 'nonce' );
	$today = current_time( 'Y-m-d' );
	$from = hf_payment_analytics_date( isset( $_GET['from'] ) ? $_GET['from'] : '', wp_date( 'Y-m-01', current_time( 'timestamp' ) ) );
	$to = hf_payment_analytics_date( isset( $_GET['to'] ) ? $_GET['to'] : '', $today );
	if ( $from > $to ) {
		wp_send_json_error( array( 'message' => 'El período es inválido.' ), 400 );
	}
	$timestamp   = current_time( 'timestamp' );
	$today       = current_time( 'Y-m-d' );
	$month_start = wp_date( 'Y-m-01', $timestamp );
	$year        = (int) wp_date( 'Y', $timestamp );
	$year_start  = $year . '-01-01';
	$data_from   = $from < $year_start ? $from : $year_start;
	$data_to     = $to > $today ? $to : $today;
	$all_rows    = hf_payment_analytics_rows( $data_from, $data_to );
	$rows        = hf_payment_analytics_filter_rows( $all_rows, $from, $to );
	$today_rows  = hf_payment_analytics_filter_rows( $all_rows, $today, $today );
	$month_rows  = hf_payment_analytics_filter_rows( $all_rows, $month_start, $today );
	$year_rows   = hf_payment_analytics_filter_rows( $all_rows, $year_start, $today );
	$aggregate = hf_payment_analytics_aggregate( $rows );
	$year_aggregate = hf_payment_analytics_aggregate( $year_rows );
	$year_total = round( array_sum( array_column( $year_rows, 'total' ) ), 2 );
	$financial  = hf_payment_analytics_financial_costs( $year_rows );
	wp_send_json_success(
		array(
			'methods' => $aggregate['methods'],
			'plans' => $aggregate['plans'],
			'weekdays' => $aggregate['weekdays'],
			'months' => $aggregate['months'],
			'products' => $aggregate['products'],
			'orders' => hf_payment_analytics_order_summaries( $rows ),
			'productZeroStock' => hf_payment_analytics_zero_stock_products(),
			'installments' => $aggregate['installments'],
			'knownInstallmentOrders' => $aggregate['known_installment_orders'],
			'financialCosts' => $financial,
			'monthly' => hf_payment_analytics_month_series( $year_rows, $year ),
			'metrics' => array(
				'sales' => count( $year_rows ),
				'todaySales' => count( $today_rows ),
				'todayTotal' => round( array_sum( array_column( $today_rows, 'total' ) ), 2 ),
				'monthTotal' => round( array_sum( array_column( $month_rows, 'total' ) ), 2 ),
				'yearTotal' => $year_total,
				'ticketAverage' => count( $year_rows ) ? round( $year_total / count( $year_rows ), 2 ) : 0,
				'yearUnits' => array_sum( array_column( $year_rows, 'units' ) ),
				'netTotal' => round( $year_total - $financial['total_cost'], 2 ),
				'yearLabel' => (string) $year,
			),
			'count' => count( $rows ),
			'units' => array_sum( array_column( $rows, 'units' ) ),
			'total' => round( array_sum( array_column( $rows, 'total' ) ), 2 ),
			'year' => $year,
			'from' => $from,
			'to' => $to,
		)
	);
}

/**
 * Add discoverable entries below the WooCommerce menu.
 */
function hf_register_payment_analytics_page() {
	if ( ! function_exists( 'wc_get_orders' ) || ! current_user_can( 'manage_woocommerce' ) ) {
		return;
	}

	add_submenu_page(
		'woocommerce',
		'Medios y pagos',
		'Medios y pagos',
		'manage_woocommerce',
		'hf-payment-dashboard',
		'hf_redirect_to_payment_dashboard'
	);

	add_submenu_page(
		'woocommerce',
		'Medios y cuotas',
		'Medios y cuotas',
		'manage_woocommerce',
		'hf-payment-analytics',
		'hf_render_payment_analytics_page'
	);
}

/** Open the full dashboard from the visible WooCommerce submenu. */
function hf_redirect_to_payment_dashboard() {
	if ( ! current_user_can( 'manage_woocommerce' ) ) {
		wp_die( esc_html__( 'No tenés permisos para ver este tablero.', 'horizon-fit-commerce' ) );
	}

	$url = add_query_arg(
		array(
			'page' => 'wc-admin',
			'path' => '/analytics/overview',
		),
		admin_url( 'admin.php' )
	);
	wp_safe_redirect( $url );
	exit;
}

/**
 * Normalize and validate a YYYY-MM-DD date.
 *
 * @param mixed  $value    Candidate value.
 * @param string $fallback Fallback date.
 * @return string
 */
function hf_payment_analytics_date( $value, $fallback ) {
	$value = is_string( $value ) ? sanitize_text_field( wp_unslash( $value ) ) : '';
	if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $value ) ) {
		$parts = explode( '-', $value );
		if ( checkdate( (int) $parts[1], (int) $parts[2], (int) $parts[0] ) ) {
			return $value;
		}
	}

	return $fallback;
}

/**
 * Read a nested value that represents an installment count.
 *
 * @param mixed $value Metadata value.
 * @return int|null
 */
function hf_payment_analytics_find_installments( $value ) {
	if ( is_object( $value ) ) {
		$value = get_object_vars( $value );
	}

	if ( is_array( $value ) ) {
		foreach ( $value as $key => $child ) {
			$key = strtolower( (string) $key );
			if ( preg_match( '/installments?|cuotas?/', $key ) ) {
				if ( is_numeric( $child ) && (int) $child > 0 && (int) $child < 100 ) {
					return (int) $child;
				}
				if ( is_string( $child ) && preg_match( '/\b([1-9][0-9]?)\b/', $child, $match ) ) {
					return (int) $match[1];
				}
			}
		}

		foreach ( $value as $child ) {
			$found = hf_payment_analytics_find_installments( $child );
			if ( null !== $found ) {
				return $found;
			}
		}
	}

	if ( is_string( $value ) && preg_match( '/(?:installments?|cuotas?)[^0-9]{0,10}([1-9][0-9]?)/i', $value, $match ) ) {
		return (int) $match[1];
	}

	return null;
}

/**
 * Read metadata through the order API and fall back to legacy postmeta.
 * Payway versions prior to HPOS compatibility wrote their transaction data
 * directly to postmeta, while Mercado Pago writes it through the order store.
 *
 * @param WC_Order $order Order object.
 * @param string   $key   Metadata key.
 * @return mixed
 */
function hf_payment_analytics_get_meta( $order, $key ) {
	$value = $order->get_meta( $key, true );
	if ( '' !== $value && null !== $value ) {
		return $value;
	}

	return get_post_meta( $order->get_id(), $key, true );
}

/**
 * Get a safe card brand from Payway or Mercado Pago metadata.
 *
 * @param WC_Order $order Order object.
 * @param string   $method Payment method id.
 * @return string
 */
function hf_payment_analytics_brand( $order, $method ) {
	$payway_data = hf_payment_analytics_get_meta( $order, '_payway_payment_data' );
	if ( is_array( $payway_data ) ) {
		foreach ( array( 'credit_card_type', 'card_type', 'brand' ) as $key ) {
			if ( ! empty( $payway_data[ $key ] ) && is_scalar( $payway_data[ $key ] ) ) {
				return sanitize_text_field( (string) $payway_data[ $key ] );
			}
		}
	}

	$brand = '';
	foreach ( $order->get_meta_data() as $meta ) {
		$key = strtolower( (string) $meta->key );
		if ( preg_match( '/(?:card|tarjeta).*(?:type|brand)|(?:type|brand).*(?:card|tarjeta)/', $key ) && is_scalar( $meta->value ) ) {
			$brand = sanitize_text_field( (string) $meta->value );
			if ( $brand ) {
				break;
			}
		}
		if ( preg_match( '/mercado.*payment|payment.*mercado/', $key ) && is_string( $meta->value ) && preg_match( '/payment method\s+([a-z0-9 _-]+)/i', $meta->value, $match ) ) {
			$brand = sanitize_text_field( trim( $match[1] ) );
			if ( $brand ) {
				break;
			}
		}
	}

	if ( $brand ) {
		return $brand;
	}

	if ( false !== strpos( $method, 'mercado' ) || false !== strpos( $method, 'meli' ) ) {
		return 'Mercado Pago';
	}

	return '—';
}

/** Normalize common gateway names so the dashboard stays in Spanish. */
function hf_payment_analytics_localized_method( $method_title, $method_id ) {
	$method_match = strtolower( remove_accents( (string) $method_title . ' ' . (string) $method_id ) );
	if ( preg_match( '/transfer|bacs|bank|banco/', $method_match ) ) {
		return 'Transferencia bancaria';
	}
	if ( preg_match( '/cash|cod|contra entrega|efectivo/', $method_match ) ) {
		return 'Pago contra entrega';
	}
	if ( preg_match( '/credit|debit|card|tarjeta/', $method_match ) ) {
		return 'Tarjeta';
	}

	return $method_title ? sanitize_text_field( $method_title ) : ( $method_id ? sanitize_text_field( $method_id ) : 'Otro medio de pago' );
}

/** Translate the two paid statuses used by this report. */
function hf_payment_analytics_status_label( $status ) {
	$labels = array(
		'processing' => 'Procesando',
		'completed' => 'Completado',
	);

	return $labels[ $status ] ?? sanitize_text_field( wc_get_order_status_name( $status ) );
}

/**
 * Extract the normalized payment information shown in the report.
 *
 * @param WC_Order $order Order object.
 * @return array
 */
function hf_payment_analytics_payment_data( $order ) {
	$method_id    = strtolower( (string) $order->get_payment_method() );
	$method_title = (string) $order->get_payment_method_title();
	$method_match = strtolower( $method_id . ' ' . $method_title );

	if ( false !== strpos( $method_match, 'payway' ) ) {
		$method = 'Payway';
	} elseif ( false !== strpos( $method_match, 'mercado' ) || false !== strpos( $method_match, 'meli' ) || false !== strpos( $method_match, 'mercadopago' ) ) {
		$method = 'Mercado Pago';
	} else {
		$method = hf_payment_analytics_localized_method( $method_title, $method_id );
	}

	$payway_data = hf_payment_analytics_get_meta( $order, '_payway_payment_data' );
	$installments = hf_payment_analytics_find_installments( $payway_data );
	if ( null === $installments ) {
		foreach ( $order->get_meta_data() as $meta ) {
			$key = strtolower( (string) $meta->key );
			if ( preg_match( '/installment|cuota/', $key ) ) {
				$installments = is_numeric( $meta->value ) && (int) $meta->value > 0
					? (int) $meta->value
					: hf_payment_analytics_find_installments( $meta->value );
				if ( null !== $installments ) {
					break;
				}
			}
		}
	}

	return array(
		'method'       => $method,
		'method_id'    => $method_id,
		'brand'        => hf_payment_analytics_brand( $order, $method_match ),
		'installments' => null !== $installments ? (int) $installments : null,
		'total'        => (float) $order->get_total(),
	);
}

/**
 * Load paid/order-complete orders and normalize them for the report.
 *
 * @param string $from Start date.
 * @param string $to   End date.
 * @return array
 */
function hf_payment_analytics_rows( $from, $to ) {
	$orders = wc_get_orders(
		array(
			'limit'        => -1,
			'status'       => array( 'processing', 'completed' ),
			'date_created' => $from . '...' . $to . ' 23:59:59',
			'orderby'      => 'date',
			'order'        => 'DESC',
			'return'       => 'objects',
		)
	);

	$rows = array();
	foreach ( $orders as $order ) {
		$data = hf_payment_analytics_payment_data( $order );
		$date = $order->get_date_created();
		$timestamp = $date ? $date->getTimestamp() : 0;
		$items = array();
		$units = 0;
		foreach ( $order->get_items( 'line_item' ) as $item ) {
			$quantity = (float) $item->get_quantity();
			if ( $quantity <= 0 ) {
				continue;
			}
			$product_id = method_exists( $item, 'get_variation_id' ) && $item->get_variation_id()
				? (int) $item->get_variation_id()
				: (int) $item->get_product_id();
			$items[] = array(
				'id'       => $product_id,
				'name'     => sanitize_text_field( $item->get_name() ),
				'sku'      => $product_id && function_exists( 'wc_get_product' ) && wc_get_product( $product_id ) ? (string) wc_get_product( $product_id )->get_sku() : '',
				'quantity' => $quantity,
				'revenue'  => (float) $item->get_total(),
			);
			$units += $quantity;
		}
		$rows[] = array(
			'order_id'     => $order->get_id(),
			'number'       => $order->get_order_number(),
			'date'         => $date ? $date->date_i18n( 'Y-m-d H:i' ) : '',
			'display_date' => $date ? wp_date( 'd/m/Y H:i', $date->getTimestamp() ) : '—',
			'status'       => hf_payment_analytics_status_label( $order->get_status() ),
			'edit_url'     => function_exists( 'wc_get_edit_order_url' ) ? wc_get_edit_order_url( $order->get_id() ) : admin_url( 'post.php?post=' . $order->get_id() . '&action=edit' ),
			'method'       => $data['method'],
			'method_id'    => $data['method_id'],
			'brand'        => $data['brand'],
			'installments' => $data['installments'],
			'total'        => $data['total'],
			'units'        => $units,
			'items'        => $items,
			'weekday'      => $timestamp ? (int) wp_date( 'N', $timestamp ) : 0,
			'month'        => $timestamp ? wp_date( 'Y-m', $timestamp ) : '',
			'month_label'  => $timestamp ? wp_date( 'F Y', $timestamp ) : '',
		);
	}

	return $rows;
}

/**
 * Return the requested catalog category for an order line.
 * Faldas are explicitly separated because the current catalog taxonomy groups
 * some of them under Shorts.
 *
 * @param array $item Normalized order item.
 * @return string
 */
function hf_payment_analytics_item_category( $item ) {
	$name = isset( $item['name'] ) ? (string) $item['name'] : '';
	if ( preg_match( '/^falda\b/i', $name ) ) {
		return 'Faldas';
	}

	$product_id = isset( $item['id'] ) ? absint( $item['id'] ) : 0;
	if ( ! $product_id || ! function_exists( 'wc_get_product' ) ) {
		return '';
	}

	$product = wc_get_product( $product_id );
	if ( $product && $product->is_type( 'variation' ) && $product->get_parent_id() ) {
		$product = wc_get_product( $product->get_parent_id() );
	}
	if ( ! $product ) {
		return '';
	}

	$terms = get_the_terms( $product->get_id(), 'product_cat' );
	if ( is_wp_error( $terms ) || ! $terms ) {
		return '';
	}

	$labels = array(
		'tops'     => 'Tops',
		'shorts'   => 'Shorts',
		'calzas'   => 'Calzas',
		'camperas' => 'Camperas',
		'faldas'   => 'Faldas',
	);
	foreach ( $terms as $term ) {
		$slug = sanitize_title( $term->slug );
		if ( isset( $labels[ $slug ] ) ) {
			return $labels[ $slug ];
		}
	}

	return '';
}

/**
 * Aggregate order rows for the overview and the detailed report.
 *
 * The report intentionally keeps orders and units separate: one order can
 * contain multiple products, so both numbers are useful to the store team.
 *
 * @param array $rows Normalized order rows.
 * @return array
 */
function hf_payment_analytics_aggregate( $rows ) {
	$weekday_labels = array( 1 => 'Lunes', 2 => 'Martes', 3 => 'Miércoles', 4 => 'Jueves', 5 => 'Viernes', 6 => 'Sábado', 7 => 'Domingo' );
	$weekdays = array();
	foreach ( $weekday_labels as $key => $label ) {
		$weekdays[ $key ] = array( 'key' => $key, 'label' => $label, 'orders' => 0, 'units' => 0, 'amount' => 0 );
	}
	$methods = array();
	$plans = array();
	$months = array();
	$products = array();
	$categories = array(
		'Tops'     => array( 'label' => 'Tops', 'units' => 0, 'orders' => 0, 'revenue' => 0 ),
		'Shorts'   => array( 'label' => 'Shorts', 'units' => 0, 'orders' => 0, 'revenue' => 0 ),
		'Calzas'   => array( 'label' => 'Calzas', 'units' => 0, 'orders' => 0, 'revenue' => 0 ),
		'Camperas' => array( 'label' => 'Camperas', 'units' => 0, 'orders' => 0, 'revenue' => 0 ),
		'Faldas'   => array( 'label' => 'Faldas', 'units' => 0, 'orders' => 0, 'revenue' => 0 ),
	);
	$installments = array();
	$known_installment_orders = 0;
	$known_installment_units = 0;

	foreach ( $rows as $row ) {
		$method = $row['method'];
		if ( ! isset( $methods[ $method ] ) ) {
			$methods[ $method ] = array( 'label' => $method, 'orders' => 0, 'units' => 0, 'amount' => 0 );
		}
		$methods[ $method ]['orders']++;
		$methods[ $method ]['units'] += $row['units'];
		$methods[ $method ]['amount'] += $row['total'];

		$plan_key = null === $row['installments'] ? 'unknown' : (string) (int) $row['installments'];
		$plan_label = null === $row['installments'] ? 'Sin dato de cuotas' : ( 1 === (int) $row['installments'] ? '1 cuota' : (int) $row['installments'] . ' cuotas' );
		$plan_id = $method . '|' . $plan_key;
		if ( ! isset( $plans[ $plan_id ] ) ) {
			$plans[ $plan_id ] = array( 'label' => $method . ' · ' . $plan_label, 'orders' => 0, 'units' => 0, 'amount' => 0 );
		}
		$plans[ $plan_id ]['orders']++;
		$plans[ $plan_id ]['units'] += $row['units'];
		$plans[ $plan_id ]['amount'] += $row['total'];

		if ( $row['weekday'] && isset( $weekdays[ $row['weekday'] ] ) ) {
			$weekdays[ $row['weekday'] ]['orders']++;
			$weekdays[ $row['weekday'] ]['units'] += $row['units'];
			$weekdays[ $row['weekday'] ]['amount'] += $row['total'];
		}
		if ( $row['month'] ) {
			if ( ! isset( $months[ $row['month'] ] ) ) {
				$months[ $row['month'] ] = array( 'key' => $row['month'], 'label' => $row['month_label'], 'orders' => 0, 'units' => 0, 'amount' => 0 );
			}
			$months[ $row['month'] ]['orders']++;
			$months[ $row['month'] ]['units'] += $row['units'];
			$months[ $row['month'] ]['amount'] += $row['total'];
		}

		if ( null !== $row['installments'] ) {
			$installment_key = (string) (int) $row['installments'];
			if ( ! isset( $installments[ $installment_key ] ) ) {
				$installments[ $installment_key ] = array( 'key' => (int) $row['installments'], 'label' => $plan_label, 'orders' => 0, 'units' => 0, 'amount' => 0, 'percentage' => 0 );
			}
			$installments[ $installment_key ]['orders']++;
			$installments[ $installment_key ]['units'] += $row['units'];
			$installments[ $installment_key ]['amount'] += $row['total'];
			$known_installment_orders++;
			$known_installment_units += $row['units'];
		}

		$seen_products = array();
		$seen_categories = array();
		foreach ( $row['items'] as $item ) {
			$product_key = $item['id'] ? (string) $item['id'] : md5( $item['name'] );
			if ( ! isset( $products[ $product_key ] ) ) {
				$products[ $product_key ] = array( 'id' => (int) $item['id'], 'name' => $item['name'], 'sku' => $item['sku'], 'units' => 0, 'orders' => 0, 'revenue' => 0 );
			}
			$products[ $product_key ]['units'] += $item['quantity'];
			$products[ $product_key ]['revenue'] += $item['revenue'];
			if ( ! isset( $seen_products[ $product_key ] ) ) {
				$products[ $product_key ]['orders']++;
				$seen_products[ $product_key ] = true;
			}

			$category = hf_payment_analytics_item_category( $item );
			if ( $category && isset( $categories[ $category ] ) ) {
				$categories[ $category ]['units']   += $item['quantity'];
				$categories[ $category ]['revenue'] += $item['revenue'];
				if ( ! isset( $seen_categories[ $category ] ) ) {
					$categories[ $category ]['orders']++;
					$seen_categories[ $category ] = true;
				}
			}
		}
	}

	$total_orders = count( $rows );
	if ( $total_orders ) {
		foreach ( $installments as &$installment ) {
			$installment['percentage'] = round( ( $installment['orders'] / $total_orders ) * 100, 1 );
		}
		unset( $installment );
	}

	$amount_sort = function ( $a, $b ) { return $b['amount'] <=> $a['amount']; };
	$unit_sort = function ( $a, $b ) {
		$units_compare = $b['units'] <=> $a['units'];
		return 0 !== $units_compare ? $units_compare : $b['revenue'] <=> $a['revenue'];
	};
	$methods = array_values( $methods );
	$plans = array_values( $plans );
	$months = array_values( $months );
	$products = array_values( $products );
	$categories = array_values( $categories );
	$installments = array_values( $installments );
	usort( $methods, $amount_sort );
	usort( $plans, $amount_sort );
	usort( $months, function ( $a, $b ) { return strcmp( $a['key'], $b['key'] ); } );
	usort( $products, $unit_sort );
	usort( $categories, $unit_sort );
	usort( $installments, function ( $a, $b ) { return $a['key'] <=> $b['key']; } );

	return array(
		'methods' => $methods,
		'plans' => $plans,
		'weekdays' => array_values( $weekdays ),
		'months' => $months,
		'products' => $products,
		'categories' => $categories,
		'installments' => $installments,
		'known_installment_orders' => $known_installment_orders,
		'known_installment_units' => $known_installment_units,
	);
}

/**
 * Keep a normalized order set inside an inclusive calendar date range.
 *
 * @param array  $rows Normalized order rows.
 * @param string $from Start date.
 * @param string $to   End date.
 * @return array
 */
function hf_payment_analytics_filter_rows( $rows, $from, $to ) {
	return array_values(
		array_filter(
			$rows,
			function ( $row ) use ( $from, $to ) {
				$date = substr( (string) ( $row['date'] ?? '' ), 0, 10 );
				return $date >= $from && $date <= $to;
			}
		)
	);
}

/** Return a safe, compact order list for the Overview table. */
function hf_payment_analytics_order_summaries( $rows ) {
	return array_map(
		static function ( $row ) {
			return array(
				'number'       => $row['number'],
				'display_date' => $row['display_date'],
				'method'       => $row['method'],
				'installments' => $row['installments'],
				'total'        => $row['total'],
				'units'        => $row['units'],
				'status'       => $row['status'],
				'edit_url'     => $row['edit_url'],
			);
		},
		array_slice( $rows, 0, 50 )
	);
}

/**
 * Calculate the financial cost of the interest-free installment plans.
 * The configured percentages are increased by the Argentine VAT rate.
 *
 * @param array $rows Normalized order rows.
 * @return array
 */
function hf_payment_analytics_financial_costs( $rows ) {
	$vat_rate = 0.21;
	$rules    = array(
		3 => 0.11,
		6 => 0.18,
	);
	$plans    = array();
	$total    = 0;

	foreach ( $rules as $installments => $base_rate ) {
		$plans[ $installments ] = array(
			'key'             => $installments,
			'label'           => $installments . ' cuotas sin interés',
			'orders'          => 0,
			'gross'           => 0,
			'base_rate'       => $base_rate,
			'base_rate_label' => (string) ( $base_rate * 100 ) . '% + IVA',
			'effective_rate'  => $base_rate * ( 1 + $vat_rate ),
			'cost'            => 0,
		);
	}

	foreach ( $rows as $row ) {
		$installments = null === $row['installments'] ? 0 : (int) $row['installments'];
		if ( ! isset( $rules[ $installments ] ) ) {
			continue;
		}

		$gross = (float) $row['total'];
		$cost  = $gross * $rules[ $installments ] * ( 1 + $vat_rate );
		$plans[ $installments ]['orders']++;
		$plans[ $installments ]['gross'] += $gross;
		$plans[ $installments ]['cost']  += $cost;
		$total += $cost;
	}

	foreach ( $plans as &$plan ) {
		$plan['gross']          = round( $plan['gross'], 2 );
		$plan['cost']           = round( $plan['cost'], 2 );
		$plan['effective_rate'] = round( $plan['effective_rate'] * 100, 2 );
	}
	unset( $plan );

	return array(
		'vat_rate'  => $vat_rate,
		'plans'     => array_values( $plans ),
		'total_cost'=> round( $total, 2 ),
	);
}

/**
 * Return the twelve calendar months of the current year, including zeros.
 *
 * @param array $rows Normalized order rows.
 * @param int   $year Calendar year.
 * @return array
 */
function hf_payment_analytics_month_series( $rows, $year ) {
	$labels = array( 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre' );
	$months = array();

	for ( $month = 1; $month <= 12; $month++ ) {
		$key            = sprintf( '%04d-%02d', $year, $month );
		$months[ $key ] = array(
			'key'    => $key,
			'label'  => $labels[ $month - 1 ],
			'orders' => 0,
			'units'  => 0,
			'amount' => 0,
		);
	}

	foreach ( $rows as $row ) {
		if ( isset( $months[ $row['month'] ] ) ) {
			$months[ $row['month'] ]['orders']++;
			$months[ $row['month'] ]['units']  += $row['units'];
			$months[ $row['month'] ]['amount'] += $row['total'];
		}
	}

	foreach ( $months as &$month ) {
		$month['amount'] = round( $month['amount'], 2 );
	}
	unset( $month );

	return array_values( $months );
}

/**
 * Find published products with no units sold in the requested period.
 * Variable products are reported by their parent name instead of once per
 * size/color variation.
 *
 * @param array $rows Normalized order rows.
 * @return array
 */
function hf_payment_analytics_zero_sales_products( $rows ) {
	if ( ! function_exists( 'wc_get_products' ) ) {
		return array();
	}

	$sold_product_ids = array();
	foreach ( $rows as $row ) {
		foreach ( $row['items'] as $item ) {
			$product_id = absint( $item['id'] );
			if ( ! $product_id || ! function_exists( 'wc_get_product' ) ) {
				continue;
			}
			$product = wc_get_product( $product_id );
			if ( $product && $product->is_type( 'variation' ) && $product->get_parent_id() ) {
				$product_id = (int) $product->get_parent_id();
			}
			$sold_product_ids[ $product_id ] = true;
		}
	}

	$zero_sales = array();
	$products   = wc_get_products(
		array(
			'limit'   => -1,
			'status'  => 'publish',
			'type'    => array( 'simple', 'variable' ),
			'orderby' => 'title',
			'order'   => 'ASC',
			'return'  => 'objects',
		)
	);

	foreach ( $products as $product ) {
		if ( isset( $sold_product_ids[ $product->get_id() ] ) ) {
			continue;
		}
		$zero_sales[] = array(
			'id'       => (int) $product->get_id(),
			'name'     => sanitize_text_field( $product->get_name() ),
			'sku'      => sanitize_text_field( (string) $product->get_sku() ),
			'quantity' => 0,
			'edit_url' => function_exists( 'get_edit_post_link' ) ? get_edit_post_link( $product->get_id(), 'raw' ) : admin_url( 'post.php?post=' . $product->get_id() . '&action=edit' ),
		);
	}

	return $zero_sales;
}

/** Return products with a known stock level below two units. */
function hf_payment_analytics_low_stock() {
	if ( ! function_exists( 'wc_get_products' ) ) {
		return array();
	}

	$low_stock = array();
	$products = wc_get_products( array( 'limit' => -1, 'status' => 'publish', 'type' => array( 'simple', 'variation' ), 'return' => 'objects' ) );
	foreach ( $products as $product ) {
		$quantity = $product->get_stock_quantity();
		$stock_status = $product->get_stock_status();
		if ( null === $quantity && 'outofstock' !== $stock_status ) {
			continue;
		}
		$quantity = null === $quantity ? 0 : (float) $quantity;
		if ( $quantity >= 2 ) {
			continue;
		}
		$name = $product->get_name();
		if ( $product->is_type( 'variation' ) && $product->get_parent_id() ) {
			$parent = wc_get_product( $product->get_parent_id() );
			if ( $parent ) {
				$name = $parent->get_name() . ' — ' . $name;
			}
		}
		$low_stock[] = array(
			'id' => (int) $product->get_id(),
			'name' => sanitize_text_field( $name ),
			'sku' => sanitize_text_field( (string) $product->get_sku() ),
			'quantity' => $quantity,
			'status' => 'outofstock' === $stock_status ? 'Sin stock' : 'Stock bajo',
			'edit_url' => function_exists( 'get_edit_post_link' ) ? get_edit_post_link( $product->get_id(), 'raw' ) : admin_url( 'post.php?post=' . $product->get_id() . '&action=edit' ),
		);
	}

	usort(
		$low_stock,
		function ( $a, $b ) {
			$quantity_compare = $a['quantity'] <=> $b['quantity'];
			return 0 !== $quantity_compare ? $quantity_compare : strcasecmp( $a['name'], $b['name'] );
		}
	);
	return $low_stock;
}

/** Return products whose complete catalog has no available stock. */
function hf_payment_analytics_zero_stock_products() {
	if ( ! function_exists( 'wc_get_products' ) ) {
		return array();
	}

	$zero_stock = array();
	$products   = wc_get_products(
		array(
			'limit'   => -1,
			'status'  => 'publish',
			'type'    => array( 'simple', 'variable' ),
			'orderby' => 'title',
			'order'   => 'ASC',
			'return'  => 'objects',
		)
	);

	foreach ( $products as $product ) {
		$has_available_stock = false;
		if ( $product->is_type( 'variable' ) ) {
			foreach ( $product->get_children() as $variation_id ) {
				$variation = wc_get_product( $variation_id );
				if ( ! $variation ) {
					continue;
				}
				$variation_quantity = $variation->get_stock_quantity();
				$variation_status   = $variation->get_stock_status();
				if ( ( null !== $variation_quantity && (float) $variation_quantity > 0 ) || 'instock' === $variation_status ) {
					$has_available_stock = true;
					break;
				}
			}
		} else {
			$quantity     = $product->get_stock_quantity();
			$stock_status = $product->get_stock_status();
			$has_available_stock = ( null !== $quantity && (float) $quantity > 0 ) || 'instock' === $stock_status;
		}

		if ( $has_available_stock ) {
			continue;
		}

		$zero_stock[] = array(
			'id'       => (int) $product->get_id(),
			'name'     => sanitize_text_field( $product->get_name() ),
			'sku'      => sanitize_text_field( (string) $product->get_sku() ),
			'quantity' => 0,
			'edit_url' => function_exists( 'get_edit_post_link' ) ? get_edit_post_link( $product->get_id(), 'raw' ) : admin_url( 'post.php?post=' . $product->get_id() . '&action=edit' ),
		);
	}

	return $zero_stock;
}

/**
 * Render the admin report.
 */
function hf_render_payment_analytics_page() {
	if ( ! current_user_can( 'manage_woocommerce' ) ) {
		wp_die( esc_html__( 'No tenés permisos para ver este informe.', 'horizon-fit-commerce' ) );
	}

	$today      = current_time( 'Y-m-d' );
	$month_start = wp_date( 'Y-m-01', current_time( 'timestamp' ) );
	$from       = hf_payment_analytics_date( isset( $_GET['from'] ) ? $_GET['from'] : '', $month_start );
	$to         = hf_payment_analytics_date( isset( $_GET['to'] ) ? $_GET['to'] : '', $today );
	$gateway    = isset( $_GET['gateway'] ) ? sanitize_key( wp_unslash( $_GET['gateway'] ) ) : 'all';
	$installment_filter = isset( $_GET['installments'] ) ? sanitize_key( wp_unslash( $_GET['installments'] ) ) : 'all';
	$is_overview = ! empty( $_GET['overview'] );

	$rows = hf_payment_analytics_rows( $from, $to );
	$rows = array_values(
		array_filter(
			$rows,
			function ( $row ) use ( $gateway, $installment_filter ) {
				$gateway_match = 'all' === $gateway
					|| ( 'payway' === $gateway && 'Payway' === $row['method'] )
					|| ( 'mercado_pago' === $gateway && 'Mercado Pago' === $row['method'] )
					|| ( 'other' === $gateway && ! in_array( $row['method'], array( 'Payway', 'Mercado Pago' ), true ) );

				$installment_match = 'all' === $installment_filter
					|| ( 'unknown' === $installment_filter && null === $row['installments'] )
					|| ( 'other' === $installment_filter && null !== $row['installments'] && ! in_array( (int) $row['installments'], array( 1, 3, 6 ), true ) )
					|| ( ctype_digit( $installment_filter ) && null !== $row['installments'] && (int) $installment_filter === (int) $row['installments'] );

				return $gateway_match && $installment_match;
			}
		)
	);

	$total_revenue = array_sum( array_column( $rows, 'total' ) );
	$total_units   = array_sum( array_column( $rows, 'units' ) );
	$aggregate     = hf_payment_analytics_aggregate( $rows );
	$low_stock     = hf_payment_analytics_low_stock();
	$chart         = array();
	foreach ( $rows as $row ) {
		$installments_label = null === $row['installments'] ? 'Sin cuotas' : $row['installments'] . ' cuotas';
		$key                = $row['method'] . '|' . $installments_label;
		if ( ! isset( $chart[ $key ] ) ) {
			$chart[ $key ] = array(
				'label'   => $row['method'] . ' · ' . $installments_label,
				'orders'  => 0,
				'total'   => 0,
			);
		}
		$chart[ $key ]['orders']++;
		$chart[ $key ]['total'] += $row['total'];
	}
	$chart = array_values( $chart );
	usort(
		$chart,
		function ( $a, $b ) {
			return $b['total'] <=> $a['total'];
		}
	);
	$chart_max = $chart ? max( array_column( $chart, 'total' ) ) : 1;
	$chart_order_max = $chart ? max( array_column( $chart, 'orders' ) ) : 1;

	$export_url = wp_nonce_url(
		add_query_arg(
			array(
				'page'         => 'hf-payment-analytics',
				'from'         => $from,
				'to'           => $to,
				'gateway'      => $gateway,
				'installments' => $installment_filter,
				'hf_export'    => 'csv',
			),
			admin_url( 'admin.php' )
		),
		'hf_payment_analytics_export',
		'_wpnonce'
	);
	?>
	<div class="wrap hf-payment-analytics">
		<h1 class="wp-heading-inline"><?php echo esc_html( $is_overview ? 'Overview' : 'Medios y cuotas' ); ?></h1>
		<a class="page-title-action" href="<?php echo esc_url( $export_url ); ?>">Exportar CSV</a>
		<hr class="wp-header-end">
		<p><?php echo esc_html( $is_overview ? 'Resumen simple de lo que cobraste: qué medio usaron, en cuántas cuotas y cuánto dinero entró.' : 'Ventas aprobadas importadas a WooCommerce. Los pedidos pendientes o cancelados no se incluyen.' ); ?></p>

		<form method="get" class="hf-payment-analytics-filters">
			<input type="hidden" name="page" value="hf-payment-analytics">
			<label>Desde <input type="date" name="from" value="<?php echo esc_attr( $from ); ?>"></label>
			<label>Hasta <input type="date" name="to" value="<?php echo esc_attr( $to ); ?>"></label>
			<label>Medio
				<select name="gateway">
					<option value="all" <?php selected( $gateway, 'all' ); ?>>Todos</option>
					<option value="payway" <?php selected( $gateway, 'payway' ); ?>>Payway</option>
					<option value="mercado_pago" <?php selected( $gateway, 'mercado_pago' ); ?>>Mercado Pago</option>
					<option value="other" <?php selected( $gateway, 'other' ); ?>>Otros</option>
				</select>
			</label>
			<label>Cuotas
				<select name="installments">
					<option value="all" <?php selected( $installment_filter, 'all' ); ?>>Todas</option>
					<option value="1" <?php selected( $installment_filter, '1' ); ?>>1 cuota</option>
					<option value="3" <?php selected( $installment_filter, '3' ); ?>>3 cuotas</option>
					<option value="6" <?php selected( $installment_filter, '6' ); ?>>6 cuotas</option>
					<option value="other" <?php selected( $installment_filter, 'other' ); ?>>Otras</option>
					<option value="unknown" <?php selected( $installment_filter, 'unknown' ); ?>>Sin dato</option>
				</select>
			</label>
			<button class="button button-primary" type="submit">Aplicar filtros</button>
		</form>

		<div class="hf-payment-analytics-kpis">
			<div><span>Pedidos aprobados</span><strong><?php echo esc_html( number_format_i18n( count( $rows ) ) ); ?></strong></div>
			<div><span>Unidades vendidas</span><strong><?php echo esc_html( number_format_i18n( $total_units ) ); ?></strong></div>
			<div><span>Total cobrado</span><strong><?php echo wp_kses_post( wc_price( $total_revenue ) ); ?></strong></div>
			<div><span>Período</span><strong><?php echo esc_html( wp_date( 'd/m/Y', strtotime( $from ) ) . ' – ' . wp_date( 'd/m/Y', strtotime( $to ) ) ); ?></strong></div>
		</div>

		<div class="hf-payment-analytics-panel">
			<h2>Ventas por medio y cuotas</h2>
			<?php if ( $chart ) : ?>
				<div class="hf-payment-analytics-chart" role="img" aria-label="Ventas agrupadas por medio de pago y cuotas">
					<?php foreach ( $chart as $bar ) : ?>
						<div class="hf-payment-analytics-bar-row">
							<div class="hf-payment-analytics-bar-label"><span><?php echo esc_html( $bar['label'] ); ?></span><strong><?php echo wp_kses_post( wc_price( $bar['total'] ) ); ?></strong></div>
							<div class="hf-payment-analytics-bar-track"><span style="width: <?php echo esc_attr( max( 3, ( $bar['total'] / $chart_max ) * 100 ) ); ?>%"></span></div>
							<small><?php echo esc_html( number_format_i18n( $bar['orders'] ) . ' pedido' . ( 1 === $bar['orders'] ? '' : 's' ) ); ?></small>
						</div>
					<?php endforeach; ?>
				</div>
			<?php else : ?>
				<p>No hay pedidos aprobados en este período con esos filtros.</p>
			<?php endif; ?>
		</div>

		<div class="hf-payment-analytics-panel">
			<h2>Cantidad de pedidos por medio y cuotas</h2>
			<?php if ( $chart ) : ?>
				<div class="hf-payment-analytics-chart" role="img" aria-label="Cantidad de pedidos agrupados por medio de pago y cuotas">
					<?php foreach ( $chart as $bar ) : ?>
						<div class="hf-payment-analytics-bar-row">
							<div class="hf-payment-analytics-bar-label"><span><?php echo esc_html( $bar['label'] ); ?></span><strong><?php echo esc_html( number_format_i18n( $bar['orders'] ) ); ?></strong></div>
							<div class="hf-payment-analytics-bar-track hf-payment-analytics-bar-track-count"><span style="width: <?php echo esc_attr( max( 3, ( $bar['orders'] / $chart_order_max ) * 100 ) ); ?>%"></span></div>
						</div>
					<?php endforeach; ?>
				</div>
			<?php else : ?>
				<p>No hay pedidos aprobados en este período con esos filtros.</p>
			<?php endif; ?>
		</div>

		<div class="hf-payment-analytics-two-columns">
			<div class="hf-payment-analytics-panel">
				<h2>Ventas por día de la semana</h2>
				<table class="widefat striped"><thead><tr><th>Día</th><th>Pedidos</th><th>Unidades</th><th>Total</th></tr></thead><tbody>
				<?php foreach ( $aggregate['weekdays'] as $day ) : ?>
					<tr><td><?php echo esc_html( $day['label'] ); ?></td><td><?php echo esc_html( number_format_i18n( $day['orders'] ) ); ?></td><td><?php echo esc_html( number_format_i18n( $day['units'] ) ); ?></td><td><?php echo wp_kses_post( wc_price( $day['amount'] ) ); ?></td></tr>
				<?php endforeach; ?>
				</tbody></table>
			</div>
			<div class="hf-payment-analytics-panel">
				<h2>Ventas por mes</h2>
				<table class="widefat striped"><thead><tr><th>Mes</th><th>Pedidos</th><th>Unidades</th><th>Total</th></tr></thead><tbody>
				<?php if ( $aggregate['months'] ) : foreach ( $aggregate['months'] as $month ) : ?>
					<tr><td><?php echo esc_html( ucfirst( $month['label'] ) ); ?></td><td><?php echo esc_html( number_format_i18n( $month['orders'] ) ); ?></td><td><?php echo esc_html( number_format_i18n( $month['units'] ) ); ?></td><td><?php echo wp_kses_post( wc_price( $month['amount'] ) ); ?></td></tr>
				<?php endforeach; else : ?>
					<tr><td colspan="4">No hay ventas mensuales para mostrar.</td></tr>
				<?php endif; ?>
				</tbody></table>
			</div>
		</div>

		<div class="hf-payment-analytics-two-columns">
			<div class="hf-payment-analytics-panel">
				<h2>Cuotas y porcentaje</h2>
				<p class="description">El porcentaje se calcula sobre todos los pedidos aprobados del periodo. Solo se cuentan como 3 o 6 los pedidos con ese dato informado.</p>
				<table class="widefat striped"><thead><tr><th>Plan</th><th>Pedidos</th><th>Unidades</th><th>Porcentaje</th><th>Total</th></tr></thead><tbody>
				<?php if ( $aggregate['installments'] ) : foreach ( $aggregate['installments'] as $installment ) : ?>
					<tr<?php echo in_array( (int) $installment['key'], array( 3, 6 ), true ) ? ' class="hf-installment-highlight"' : ''; ?>><td><?php echo esc_html( $installment['label'] ); ?></td><td><?php echo esc_html( number_format_i18n( $installment['orders'] ) ); ?></td><td><?php echo esc_html( number_format_i18n( $installment['units'] ) ); ?></td><td><?php echo esc_html( number_format_i18n( $installment['percentage'], 1 ) . '%' ); ?></td><td><?php echo wp_kses_post( wc_price( $installment['amount'] ) ); ?></td></tr>
				<?php endforeach; else : ?>
					<tr><td colspan="5">No hay datos de cuotas en este período.</td></tr>
				<?php endif; ?>
				</tbody></table>
			</div>
			<div class="hf-payment-analytics-panel">
				<h2>Artículos más vendidos</h2>
				<table class="widefat striped"><thead><tr><th>Artículo</th><th>Unidades</th><th>Pedidos</th><th>Facturación</th></tr></thead><tbody>
				<?php if ( $aggregate['products'] ) : foreach ( array_slice( $aggregate['products'], 0, 10 ) as $product ) : ?>
					<tr><td><?php echo esc_html( $product['name'] ); ?><?php if ( $product['sku'] ) : ?><small class="hf-muted">SKU <?php echo esc_html( $product['sku'] ); ?></small><?php endif; ?></td><td><?php echo esc_html( number_format_i18n( $product['units'] ) ); ?></td><td><?php echo esc_html( number_format_i18n( $product['orders'] ) ); ?></td><td><?php echo wp_kses_post( wc_price( $product['revenue'] ) ); ?></td></tr>
				<?php endforeach; else : ?>
					<tr><td colspan="4">No hay artículos vendidos en este período.</td></tr>
				<?php endif; ?>
				</tbody></table>
			</div>
		</div>

		<div class="hf-payment-analytics-panel">
			<h2>Stock crítico</h2>
			<p class="description">Productos con menos de 2 unidades. Las filas en rojo requieren reposición.</p>
			<table class="widefat striped"><thead><tr><th>Artículo</th><th>SKU</th><th>Unidades</th><th>Estado</th></tr></thead><tbody>
			<?php if ( $low_stock ) : foreach ( $low_stock as $product ) : ?>
				<tr class="hf-low-stock-row"><td><a href="<?php echo esc_url( $product['edit_url'] ); ?>"><?php echo esc_html( $product['name'] ); ?></a></td><td><?php echo esc_html( $product['sku'] ? $product['sku'] : '—' ); ?></td><td><strong><?php echo esc_html( number_format_i18n( $product['quantity'] ) ); ?></strong></td><td><span class="hf-low-stock-badge"><?php echo esc_html( $product['status'] ); ?></span></td></tr>
			<?php endforeach; else : ?>
				<tr><td colspan="4">No hay productos con menos de 2 unidades.</td></tr>
			<?php endif; ?>
			</tbody></table>
		</div>

		<div class="hf-payment-analytics-panel">
			<h2>Detalle de pedidos</h2>
			<table class="widefat fixed striped">
				<thead><tr><th>Pedido</th><th>Fecha</th><th>Medio</th><th>Marca</th><th>Cuotas</th><th>Total</th><th>Estado</th></tr></thead>
				<tbody>
				<?php if ( $rows ) : foreach ( $rows as $row ) : ?>
					<tr>
						<td><a href="<?php echo esc_url( $row['edit_url'] ); ?>">#<?php echo esc_html( $row['number'] ); ?></a></td>
						<td><?php echo esc_html( $row['display_date'] ); ?></td>
						<td><?php echo esc_html( $row['method'] ); ?></td>
						<td><?php echo esc_html( $row['brand'] ); ?></td>
						<td><?php echo esc_html( null === $row['installments'] ? 'Sin dato' : $row['installments'] . ' cuotas' ); ?></td>
						<td><?php echo wp_kses_post( wc_price( $row['total'] ) ); ?></td>
						<td><?php echo esc_html( $row['status'] ); ?></td>
					</tr>
				<?php endforeach; else : ?>
					<tr><td colspan="7">No hay pedidos para mostrar.</td></tr>
				<?php endif; ?>
				</tbody>
			</table>
		</div>
	</div>
	<style>
		.hf-payment-analytics-filters { display:flex; flex-wrap:wrap; gap:12px; align-items:end; background:#fff; padding:16px; margin:18px 0; border:1px solid #dcdcde; }
		.hf-payment-analytics-filters label { display:flex; flex-direction:column; gap:5px; font-weight:600; }
		.hf-payment-analytics-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; margin:18px 0; max-width:1100px; }
		.hf-payment-analytics-kpis > div { background:#fff; border:1px solid #dcdcde; padding:18px 20px; border-radius:4px; }
		.hf-payment-analytics-kpis span { display:block; color:#646970; margin-bottom:8px; }
		.hf-payment-analytics-kpis strong { font-size:24px; color:#1d2327; }
		.hf-payment-analytics-panel { background:#fff; border:1px solid #dcdcde; padding:18px 20px; margin:18px 0; max-width:1100px; }
		.hf-payment-analytics-panel h2 { margin-top:0; }
		.hf-payment-analytics-bar-row { margin:18px 0; max-width:900px; }
		.hf-payment-analytics-bar-label { display:flex; justify-content:space-between; gap:20px; margin-bottom:5px; }
		.hf-payment-analytics-bar-track { height:14px; background:#f0f0f1; border-radius:99px; overflow:hidden; }
		.hf-payment-analytics-bar-track span { display:block; height:100%; background:linear-gradient(90deg,#4f008c,#7d35b2); border-radius:99px; }
		.hf-payment-analytics-bar-track-count span { background:linear-gradient(90deg,#008a6e,#25b89c); }
		.hf-payment-analytics-bar-row small { color:#646970; }
		.hf-payment-analytics-two-columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; max-width:1100px; }
		.hf-payment-analytics-two-columns .hf-payment-analytics-panel { min-width:0; }
		.hf-payment-analytics-panel td small.hf-muted { display:block; color:#646970; margin-top:3px; }
		.hf-installment-highlight td { background:#f7f1ff; }
		.hf-low-stock-row td { background:#fff0f0 !important; color:#8a2424; border-top-color:#f0b5b5; }
		.hf-low-stock-row a { color:#a00; font-weight:600; }
		.hf-low-stock-badge { display:inline-block; padding:3px 7px; border-radius:3px; background:#d63638; color:#fff; font-weight:600; font-size:11px; }
		@media (max-width:782px) { .hf-payment-analytics-kpis { grid-template-columns:1fr; } .hf-payment-analytics-two-columns { grid-template-columns:1fr; } .hf-payment-analytics-bar-label { display:block; } }
	</style>
	<?php
}

/**
 * Export the currently filtered report as CSV.
 */
function hf_handle_payment_analytics_export() {
	if ( ! is_admin() || empty( $_GET['hf_export'] ) || 'csv' !== $_GET['hf_export'] || empty( $_GET['page'] ) || 'hf-payment-analytics' !== $_GET['page'] ) {
		return;
	}
	if ( ! current_user_can( 'manage_woocommerce' ) ) {
		wp_die( esc_html__( 'No tenés permisos para exportar este informe.', 'horizon-fit-commerce' ) );
	}
	check_admin_referer( 'hf_payment_analytics_export' );

	$today = current_time( 'Y-m-d' );
	$from  = hf_payment_analytics_date( isset( $_GET['from'] ) ? $_GET['from'] : '', wp_date( 'Y-m-01', current_time( 'timestamp' ) ) );
	$to    = hf_payment_analytics_date( isset( $_GET['to'] ) ? $_GET['to'] : '', $today );
	$rows  = hf_payment_analytics_rows( $from, $to );

	nocache_headers();
	header( 'Content-Type: text/csv; charset=utf-8' );
	header( 'Content-Disposition: attachment; filename=horizon-fit-medios-y-cuotas-' . $from . '-' . $to . '.csv' );
	$output = fopen( 'php://output', 'w' );
	fputcsv( $output, array( 'Pedido', 'Fecha', 'Medio', 'Marca', 'Cuotas', 'Total', 'Estado' ) );
	foreach ( $rows as $row ) {
		fputcsv( $output, array( $row['number'], $row['date'], $row['method'], $row['brand'], null === $row['installments'] ? '' : $row['installments'], $row['total'], $row['status'] ) );
	}
	fclose( $output );
	exit;
}
