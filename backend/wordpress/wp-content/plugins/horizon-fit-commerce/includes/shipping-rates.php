<?php
/**
 * Tarifas de envío de Horizon Fit.
 *
 * El método se registra en la zona "Resto de las ubicaciones" para que el
 * Store API tenga una tarifa real que recalcular al elegir la provincia.
 * Legacy amounts include IVA. Transter amounts are net.
 */

if (! defined('ABSPATH')) {
    exit;
}

if (! defined('HF_COMMERCE_FREE_SHIPPING_THRESHOLD')) {
    define('HF_COMMERCE_FREE_SHIPPING_THRESHOLD', 200000);
}

function hf_commerce_shipping_cost_for_state($state) {
    $state = strtoupper(trim((string) $state));

    if ($state === 'C') {
        return 6655;
    }

    if ($state === 'B') {
        return 12200;
    }

    return 22100;
}

function hf_commerce_transter_rates_enabled() {
    return defined('HF_COMMERCE_TRANSTER_RATES_ENABLED') && HF_COMMERCE_TRANSTER_RATES_ENABLED === true;
}

function hf_commerce_transter_net_rates() {
    // CABA/GBA usan SAME DAY / NEXT DAY. Las categorías nacionales usan
    // el tramo 1–2 kg, según el tarifario entregado.
    return array(
        'caba' => 5303,
        'gba_a' => 8477,
        'gba_b' => 13500,
        'gba_c' => 14950,
        // Known GBA postcodes without a verified ring assignment use the
        // commercial GBA C fallback, without pretending they are GBA C.
        'gba_c_fallback' => 14950,
        'ba_interior' => 12000,
        'local' => 8360,
        'regional' => 10667,
        'nacional_1' => 11167,
        'nacional_2' => 13136,
    );
}

function hf_commerce_transter_required_zone_sets() {
    // A valid production map must contain either the legacy national
    // categories or the complete same-day CABA/GBA service. Additional
    // categories may be present, but a partial map is never activated.
    return array(
        array('caba', 'local', 'regional', 'nacional_1', 'nacional_2'),
        array('caba', 'gba_a', 'gba_b', 'gba_c'),
    );
}

function hf_commerce_transter_postcode($province, $postcode) {
    $postcode = strtoupper(trim($postcode));
    if (preg_match('/^[1-9][0-9]{3}$/D', $postcode)) {
        return $postcode;
    }

    return preg_match('/^[A-Z][1-9][0-9]{3}[A-Z]{3}$/D', $postcode) && $postcode[0] === $province ? $postcode : '';
}

function hf_commerce_transter_postal_zones() {
    static $zones = null;
    static $loaded_signature = null;
    $file = defined('HF_COMMERCE_TRANSTER_ZONES_FILE') ? HF_COMMERCE_TRANSTER_ZONES_FILE : '';
    if (! is_string($file) || ! is_file($file) || ! is_readable($file)) {
        $zones = array();
        $loaded_signature = 'missing';
        return $zones;
    }

    $signature = hash_file('sha256', $file);
    if ($zones !== null && $loaded_signature === $signature) {
        return $zones;
    }
    $zones = array();
    $loaded_signature = $signature;

    $rows = json_decode((string) file_get_contents($file), true);
    if (! is_array($rows) || ! array_is_list($rows)) {
        return $zones;
    }

    $index = array();
    $candidates = array();
    $province_defaults = array();
    $ambiguous = array();
    $found_zones = array();
    $allowed_zones = hf_commerce_transter_net_rates();
    $provinces = WC()->countries->get_states('AR');
    foreach ($rows as $row) {
        $province = $row['province'] ?? null;
        $zone = $row['zone'] ?? null;
        $is_caba = $zone === 'caba';
        $is_gba = in_array($zone, array('gba_a', 'gba_b', 'gba_c', 'gba_c_fallback'), true);
        $is_global = $province === '*';
        $is_province_only = ($row['province_only'] ?? false) === true;
        if ($is_province_only) {
            if (! is_string($province) || $is_global || in_array($province, array('B', 'C'), true)
                || ! is_string($zone) || ! isset($allowed_zones[$zone])
                || $is_caba || $is_gba) {
                return $zones;
            }
            if (! isset($province_defaults[$province])
                || $allowed_zones[$zone] < $allowed_zones[$province_defaults[$province]]) {
                $province_defaults[$province] = $zone;
            }
            $found_zones[$zone] = true;
            continue;
        }
        $postcodes = isset($row['postcodes']) && is_array($row['postcodes'])
            ? $row['postcodes']
            : array($row['postcode'] ?? null);
        if ((! is_string($province) || (! $is_global && ! isset($provinces[$province])))
            || ! is_string($zone) || ! isset($allowed_zones[$zone])
            || ($province === 'C') !== $is_caba || ($is_gba && $province !== 'B')
            || ($is_global && ($is_caba || $is_gba))) {
            return $zones;
        }

        foreach ($postcodes as $raw_postcode) {
            if (! is_string($raw_postcode)) {
                return $zones;
            }
            $postcode = $is_global
                ? strtoupper(trim($raw_postcode))
                : hf_commerce_transter_postcode($province, $raw_postcode);
            if ($postcode === '' || ($is_global && ! preg_match('/^[1-9][0-9]{3}$/D', $postcode))) {
                return $zones;
            }
            $index_province = $is_global ? '*' : $province;
            if (! isset($candidates[$index_province][$postcode])) {
                $candidates[$index_province][$postcode] = array();
            }
            if (! in_array($zone, $candidates[$index_province][$postcode], true)) {
                $candidates[$index_province][$postcode][] = $zone;
            }
            $found_zones[$zone] = true;
        }
    }

    foreach ($candidates as $index_province => $postcode_candidates) {
        foreach ($postcode_candidates as $postcode => $candidate_zones) {
            if (count($candidate_zones) === 1) {
                $index[$index_province][$postcode] = $candidate_zones[0];
                continue;
            }
            $all_gba = true;
            foreach ($candidate_zones as $candidate_zone) {
                if (! in_array($candidate_zone, array('gba_a', 'gba_b', 'gba_c', 'gba_c_fallback', 'ba_interior'), true)) {
                    $all_gba = false;
                    break;
                }
            }
            if (! $all_gba) {
                return $zones;
            }
            $ambiguous[$index_province][$postcode] = $candidate_zones;
        }
    }

    foreach (hf_commerce_transter_required_zone_sets() as $required) {
        $complete = true;
        foreach ($required as $required_zone) {
            if (empty($found_zones[$required_zone])) {
                $complete = false;
                break;
            }
        }
        if ($complete) {
            $zones = array(
                'postal' => $index,
                'candidates' => $candidates,
                'province_defaults' => $province_defaults,
                'ambiguous' => $ambiguous,
            );
            break;
        }
    }

    return $zones;
}

function hf_commerce_transter_quote($destination) {
    $country = strtoupper(trim((string) ($destination['country'] ?? '')));
    $province = strtoupper(trim((string) ($destination['state'] ?? '')));
    $raw_postcode = trim((string) ($destination['postcode'] ?? ''));
    $postcode = hf_commerce_transter_postcode($province, $raw_postcode);
    if ($country !== 'AR' || ($province === 'B' && $postcode === '')
        || ($province === 'C' && $raw_postcode !== '' && $postcode === '')) {
        return null;
    }

    $zones = hf_commerce_transter_postal_zones();
    if ($zones === array() || ! wc_tax_enabled() || get_option('woocommerce_shipping_tax_class') !== 'transter-shipping') {
        return null;
    }

    if ($province === 'C') {
        $cp4 = strlen($postcode) === 4 ? $postcode : substr($postcode, 1, 4);
        // A Buenos Aires postcode cannot be priced as a CABA delivery just
        // because the customer selected CABA in the province field.
        if ($postcode !== '' && ((int) $cp4 < 1000 || (int) $cp4 > 1499)) {
            return null;
        }
        $zone = 'caba';
    } elseif ($province === 'B') {
        $cp4 = strlen($postcode) === 4 ? $postcode : substr($postcode, 1, 4);
        $postal = $zones['postal'];
        // An exact CPA assignment wins over its four-digit CP. Otherwise,
        // average all verified GBA ring candidates for a shared CP. A known
        // GBA fallback is priced as GBA C without claiming a ring assignment.
        $mapped_zone = strlen($postcode) > 4
            ? ($postal[$province][$postcode] ?? null)
            : null;
        $candidate_zones = $mapped_zone !== null
            ? array($mapped_zone)
            : ($zones['candidates'][$province][$cp4] ?? array());
        if ($candidate_zones === array()) {
            // A syntactically valid Buenos Aires CP is still a shippable
            // destination. Use the commercial GBA C fallback without
            // claiming that the postcode belongs to that ring.
            $zone = 'gba_c_fallback';
        } elseif (count($candidate_zones) === 1) {
            $zone = $candidate_zones[0];
        } else {
            $zone = $candidate_zones;
        }
    } else {
        // For provinces outside CABA/Buenos Aires the source tariff table
        // overlaps categories. Use the lowest configured tariff by province;
        // postcode is intentionally not required or used here.
        $zone = $zones['province_defaults'][$province] ?? null;
    }
    if ($zone === null) {
        return null;
    }

    $tax_rates = WC_Tax::get_shipping_tax_rates();
    $rates = hf_commerce_transter_net_rates();
    $cost = is_array($zone)
        ? array_sum(array_map(static function ($candidate) use ($rates) {
            return $rates[$candidate];
        }, $zone)) / count($zone)
        : $rates[$zone];
    $taxes = WC_Tax::calc_shipping_tax($cost, $tax_rates);
    if (array_sum($taxes) <= 0) {
        return null;
    }

    return array('cost' => $cost, 'taxes' => $taxes);
}

function hf_commerce_transter_requires_cpa($destination) {
    // Shared GBA CPs are priced from the arithmetic mean of their verified
    // candidate rings. Keep this extension for backwards compatibility, but
    // never require a CPA merely because a CP has multiple candidates.
    return false;
}

function hf_commerce_transter_unmapped_ba_postcode($destination) {
    // Valid Buenos Aires postcodes use the explicit GBA C commercial fallback
    // when the carrier map has no category, so they are never blocked here.
    return false;
}

function hf_commerce_transter_shipping_packages($packages) {
    if (hf_commerce_transter_rates_enabled()) {
        foreach ($packages as &$package) {
            // WooCommerce includes these effective inputs in its shipping cache key.
            $package['hf_transter_quote'] = hf_commerce_transter_quote($package['destination'] ?? array());
        }
    }

    return $packages;
}
add_filter('woocommerce_cart_shipping_packages', 'hf_commerce_transter_shipping_packages', 100);

function hf_commerce_apply_shipping_rate($rates, $package) {
    $destination = is_array($package['destination'] ?? null) ? $package['destination'] : array();
    $state = trim((string) ($destination['state'] ?? ''));

    // Sin provincia todavía no mostramos ni sumamos un envío estimado.
    if ($state === '') {
        return array();
    }

    $contents_cost = (float) ($package['contents_cost'] ?? 0);
    $taxes = array();
    if (hf_commerce_transter_rates_enabled()) {
        $quote = array_key_exists('hf_transter_quote', $package)
            ? $package['hf_transter_quote']
            : hf_commerce_transter_quote($destination);
        if ($quote === null) {
            return array();
        }
        $cost = $quote['cost'];
        $taxes = $quote['taxes'];
    } else {
        $cost = hf_commerce_shipping_cost_for_state($state);
    }
    if (round(wc_add_number_precision($contents_cost)) >= wc_add_number_precision(HF_COMMERCE_FREE_SHIPPING_THRESHOLD)) {
        $cost = 0;
        $taxes = array();
    }
    $rate = new WC_Shipping_Rate(
        'hf_provincial_shipping',
        $cost === 0
            ? __('Envío gratis', 'horizon-fit-commerce')
            : __('Envío a domicilio', 'horizon-fit-commerce'),
        $cost,
        $taxes,
        'hf_provincial_shipping'
    );

    return array($rate->get_id() => $rate);
}
add_filter('woocommerce_package_rates', 'hf_commerce_apply_shipping_rate', 100, 2);

function hf_commerce_register_shipping_checkout_data() {
    if (! function_exists('woocommerce_store_api_register_endpoint_data')) {
        return;
    }

    if (hf_commerce_transter_rates_enabled()) {
        woocommerce_store_api_register_endpoint_data(array(
            'endpoint' => 'cart',
            'namespace' => 'horizon-fit-shipping',
            'data_callback' => static function () {
                $destination = array(
                    'country' => WC()->customer->get_shipping_country(),
                    'state' => WC()->customer->get_shipping_state(),
                    'postcode' => WC()->customer->get_shipping_postcode(),
                );
                return array(
                    'enabled' => true,
                    'requires_cpa' => hf_commerce_transter_requires_cpa($destination),
                    'unmapped_ba_postcode' => hf_commerce_transter_unmapped_ba_postcode($destination),
                );
            },
            'schema_callback' => static function () {
                return array(
                    'enabled' => array('type' => 'boolean', 'readonly' => true),
                    'requires_cpa' => array('type' => 'boolean', 'readonly' => true),
                    'unmapped_ba_postcode' => array('type' => 'boolean', 'readonly' => true),
                );
            },
            'schema_type' => ARRAY_A,
        ));
    }
    woocommerce_store_api_register_endpoint_data(array(
        'endpoint' => 'checkout',
        'namespace' => 'horizon-fit-shipping',
        'schema_callback' => static function () {
            return array(
                'confirmed_total' => array('type' => 'string', 'pattern' => '^[0-9]+$'),
                'confirmed_shipping' => array('type' => 'string', 'pattern' => '^[0-9]+$'),
            );
        },
        'schema_type' => ARRAY_A,
    ));
}
add_action('woocommerce_blocks_loaded', 'hf_commerce_register_shipping_checkout_data');

function hf_commerce_verify_checkout_shipping_total($order, $request) {
    if ($request->get_method() !== 'POST' || ! WC()->cart->needs_shipping()) {
        return;
    }
    $confirmation = $request['extensions']['horizon-fit-shipping'] ?? null;
    if (! hf_commerce_transter_rates_enabled() && $confirmation === null) {
        return;
    }

    $total = (string) round(wc_add_number_precision((float) $order->get_total()));
    $shipping = (string) (round(wc_add_number_precision((float) $order->get_shipping_total()))
        + round(wc_add_number_precision((float) $order->get_shipping_tax())));
    if (! $order->get_items('shipping') || ($confirmation['confirmed_total'] ?? '') !== $total
        || ($confirmation['confirmed_shipping'] ?? '') !== $shipping) {
        throw new Automattic\WooCommerce\StoreApi\Exceptions\RouteException(
            'hf_checkout_shipping_changed',
            __('El total cambió. Revisá el importe actualizado antes de pagar.', 'horizon-fit-commerce'),
            409
        );
    }
}
add_action('woocommerce_store_api_checkout_update_order_from_request', 'hf_commerce_verify_checkout_shipping_total', 10, 2);

function hf_commerce_ensure_provincial_shipping_method() {
    if (! class_exists('WC_Shipping_Zones')) {
        return;
    }

    global $wpdb;
    $method_instance = $wpdb->get_var($wpdb->prepare(
        "SELECT instance_id FROM {$wpdb->prefix}woocommerce_shipping_zone_methods WHERE zone_id = 0 AND method_id = %s LIMIT 1",
        'flat_rate'
    ));
    if ($method_instance) {
        return;
    }

    $zone = WC_Shipping_Zones::get_zone(0);
    if (! $zone) {
        return;
    }

    // Flat rate sólo aporta la instancia base; el filtro anterior reemplaza
    // su importe por la tarifa provincial de Horizon Fit.
    $zone->add_shipping_method('flat_rate');
}
add_action('woocommerce_init', 'hf_commerce_ensure_provincial_shipping_method', 30);

