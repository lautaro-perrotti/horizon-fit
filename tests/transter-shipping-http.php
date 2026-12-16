<?php

// Run in a disposable WordPress container with /repo mounted read-only.
if (getenv('HF_SHIPPING_TEST_RUN') !== '1' || getenv('WORDPRESS_DB_NAME') !== 'shipping_test') {
    throw new RuntimeException('This test requires a disposable shipping_test database.');
}

$phase = $argv[1] ?? 'test';
$site = 'http://127.0.0.1';
$_SERVER['HTTP_HOST'] = '127.0.0.1';
$postal_file = '/tmp/hf-transter-test-zones.json';
$enable_file = '/tmp/hf-transter-test-enabled';
if ($phase === 'install') {
    if (! is_dir('/var/www/html/wp-content/mu-plugins')) {
        mkdir('/var/www/html/wp-content/mu-plugins');
    }
    if (! is_link('/var/www/html/wp-content/plugins/woocommerce')) {
        symlink('/repo/backend/wordpress/wp-content/plugins/woocommerce', '/var/www/html/wp-content/plugins/woocommerce');
    }
    file_put_contents('/var/www/html/wp-content/mu-plugins/shipping-test.php', <<<'PHP'
<?php
define('HF_COMMERCE_TRANSTER_RATES_ENABLED', is_file('/tmp/hf-transter-test-enabled'));
define('HF_COMMERCE_TRANSTER_ZONES_FILE', '/tmp/hf-transter-test-zones.json');
add_filter('pre_wp_mail', '__return_true');
add_filter('pre_http_request', static function ($pre, $args, $url) {
    return wp_parse_url($url, PHP_URL_HOST) === '127.0.0.1' ? $pre : new WP_Error('shipping_test_offline');
}, 10, 3);
require '/repo/backend/wordpress/wp-content/plugins/horizon-fit-commerce/includes/shipping-rates.php';
PHP);
    define('WP_INSTALLING', true);
    require '/var/www/html/wp-load.php';
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    require_once ABSPATH . 'wp-admin/includes/plugin.php';
    if (! is_blog_installed()) {
        wp_install('Shipping test', 'shipping-test', 'shipping-test@example.invalid', false, '', wp_generate_password());
    }
    update_option('siteurl', $site);
    update_option('home', $site);
    $activation = activate_plugin('woocommerce/woocommerce.php');
    if (is_wp_error($activation)) {
        throw new RuntimeException($activation->get_error_message());
    }
    exit;
}

require '/var/www/html/wp-load.php';

function expect($expected, $actual, $label) {
    if ($expected !== $actual) {
        throw new RuntimeException($label . ': ' . var_export(array('expected' => $expected, 'actual' => $actual), true));
    }
}

if ($phase === 'seed') {
    update_option('woocommerce_default_country', 'AR:C');
    update_option('woocommerce_allowed_countries', 'specific');
    update_option('woocommerce_specific_allowed_countries', array('AR'));
    update_option('woocommerce_currency', 'ARS');
    update_option('woocommerce_price_num_decimals', 2);
    update_option('woocommerce_calc_taxes', 'yes');
    update_option('woocommerce_tax_based_on', 'shipping');
    update_option('woocommerce_shipping_tax_class', 'transter-shipping');
    update_option('woocommerce_bacs_settings', array('enabled' => 'yes', 'title' => 'Test bank transfer'));
    update_option('woocommerce_enable_guest_checkout', 'yes');
    WC_Tax::create_tax_class('Transter shipping');
    WC_Tax::_insert_tax_rate(array(
        'tax_rate_country' => 'AR', 'tax_rate' => '21.0000', 'tax_rate_name' => 'IVA',
        'tax_rate_shipping' => 1, 'tax_rate_class' => 'transter-shipping',
    ));
    foreach (array('40000', '199999.99', '200000') as $price) {
        $product = new WC_Product_Simple();
        $product->set_name('Shipping test ' . $price);
        $product->set_sku('shipping-test-' . $price);
        $product->set_regular_price($price);
        $product->set_tax_status('none');
        $product->save();
    }
    $coupon = new WC_Coupon();
    $coupon->set_code('shipping-test-discount');
    $coupon->set_discount_type('fixed_cart');
    $coupon->set_amount(1);
    $coupon->save();
    exit;
}

function store_request($route, $body, &$token) {
    global $site;
    $headers = array('Content-Type: application/json');
    if ($token !== '') {
        $headers[] = 'Cart-Token: ' . $token;
    }
    $context = stream_context_create(array('http' => array(
        'method' => $body === null ? 'GET' : 'POST',
        'header' => implode("\r\n", $headers),
        'content' => $body === null ? '' : wp_json_encode($body),
        'ignore_errors' => true,
        'timeout' => 15,
    )));
    $response = file_get_contents($site . '/?rest_route=/wc/store/v1/' . $route, false, $context);
    foreach ($http_response_header as $header) {
        if (stripos($header, 'Cart-Token: ') === 0) {
            $token = trim(substr($header, 12));
        }
    }

    return array((int) explode(' ', $http_response_header[0])[1], json_decode($response, true));
}

function new_cart($price) {
    $token = '';
    list($status) = store_request('cart', null, $token);
    expect(200, $status, 'Start cart');
    $id = wc_get_product_id_by_sku('shipping-test-' . $price);
    list($status, $body) = store_request('cart/add-item', array('id' => $id, 'quantity' => 1), $token);
    expect(201, $status, 'Add product: ' . wp_json_encode($body['message'] ?? ''));

    return array($token, $id);
}

function address($province, $postcode, $billing = false) {
    $address = array(
        'first_name' => 'Shipping', 'last_name' => 'Test', 'company' => '', 'country' => 'AR',
        'state' => $province, 'postcode' => $postcode, 'city' => 'Test',
        'address_1' => 'Test 123', 'address_2' => '', 'phone' => '1111111111',
    );
    if ($billing) {
        $address['email'] = 'shipping-test@example.invalid';
    }
    return $address;
}

function quote($province, $postcode, &$token) {
    list($status, $cart) = store_request('cart/update-customer', array(
        'shipping_address' => address($province, $postcode),
        'billing_address' => address($province, $postcode, true),
    ), $token);
    expect(200, $status, 'Update destination: ' . wp_json_encode($cart['message'] ?? ''));

    return $cart;
}

function expect_shipping($cart, $net, $tax) {
    expect((string) $net, $cart['totals']['total_shipping'], 'Shipping net');
    expect((string) $tax, $cart['totals']['total_shipping_tax'], 'Shipping IVA');
    $selected = array_values(array_filter($cart['shipping_rates'][0]['shipping_rates'], static function ($rate) {
        return $rate['selected'];
    }));
    expect('hf_provincial_shipping', $selected[0]['rate_id'], 'Selected method');
}

// Synthetic assignments exercise resolution and precedence. They are not a carrier table.
$postal_zones = array(
    array('province' => 'C', 'postcode' => '1000', 'zone' => 'caba'),
    array('province' => 'B', 'postcode' => '1804', 'zone' => 'gba_b'),
    array('province' => 'B', 'postcode' => '1804', 'zone' => 'gba_c'),
    array('province' => 'B', 'postcode' => '1814', 'zone' => 'ba_interior'),
    array('province' => 'B', 'postcode' => 'B1814ABC', 'zone' => 'ba_interior'),
    array('province' => 'B', 'postcode' => '1708', 'zone' => 'gba_a'),
    array('province' => 'B', 'postcode' => 'B1708ABC', 'zone' => 'gba_a'),
    array('province' => 'B', 'postcode' => '1884', 'zone' => 'gba_c'),
    array('province' => 'B', 'postcode' => '1878', 'zone' => 'gba_b'),
    array('province' => 'B', 'postcode' => '2341', 'zone' => 'ba_interior'),
    array('province' => 'B', 'postcode' => '8000', 'zone' => 'ba_interior'),
    array('province' => 'B', 'postcode' => '1755', 'zone' => 'gba_c_fallback'),
    array('province' => 'B', 'postcode' => '1601', 'zone' => 'gba_a'),
    array('province' => 'B', 'postcode' => '1601', 'zone' => 'gba_c'),
    array('province' => 'B', 'postcode' => '1603', 'zone' => 'gba_a'),
    array('province' => 'B', 'postcode' => '1603', 'zone' => 'ba_interior'),
    array('province' => 'B', 'postcode' => '1605', 'zone' => 'gba_a'),
    array('province' => 'B', 'postcode' => '1605', 'zone' => 'gba_b'),
    array('province' => 'B', 'postcode' => '1607', 'zone' => 'gba_a'),
    array('province' => 'B', 'postcode' => '1607', 'zone' => 'gba_b'),
    array('province' => 'B', 'postcode' => '1607', 'zone' => 'gba_c'),
    array('province' => 'S', 'postcode' => '2341', 'zone' => 'nacional_2'),
    array('province' => '*', 'postcodes' => array('1625'), 'zone' => 'regional'),
    array('province' => '*', 'postcodes' => array('2139'), 'zone' => 'nacional_1'),
    array('province' => '*', 'postcodes' => array('3400'), 'zone' => 'nacional_2'),
    array('province' => 'W', 'zone' => 'regional', 'province_only' => true),
    array('province' => 'W', 'zone' => 'nacional_2', 'province_only' => true),
    array('province' => 'X', 'zone' => 'nacional_1', 'province_only' => true),
    array('province' => 'K', 'zone' => 'nacional_2', 'province_only' => true),
    array('province' => 'S', 'zone' => 'regional', 'province_only' => true),
    array('province' => 'S', 'zone' => 'nacional_1', 'province_only' => true),
    array('province' => 'S', 'zone' => 'nacional_2', 'province_only' => true),
);

if (is_file($enable_file)) {
    unlink($enable_file);
}
list($token) = new_cart('40000');
expect_shipping(quote('C', '1000', $token), 665500, 0);
file_put_contents($postal_file, wp_json_encode($postal_zones));
touch($enable_file);

$caba = quote('C', 'C1000ABC', $token);
expect(true, $caba['extensions']['horizon-fit-shipping']['enabled'], 'Active tariff contract');
expect_shipping($caba, 530300, 111363);
expect_shipping(quote('C', '', $token), 530300, 111363);
expect_shipping(quote('C', '1425', $token), 530300, 111363);
foreach (array(
    array('B', '1804', 1422500, 298725),
    array('B', '1814', 1200000, 252000),
    array('B', 'B1814ABC', 1200000, 252000),
    array('B', '1708', 847700, 178017),
    array('B', 'B1708ABC', 847700, 178017),
    array('B', '1884', 1495000, 313950),
    array('B', '1878', 1350000, 283500),
    array('B', '2341', 1200000, 252000),
    array('S', '', 1066700, 224007),
) as list($province, $cp, $net, $tax)) {
    expect_shipping(quote($province, $cp, $token), $net, $tax);
}

list($token, $id) = new_cart('40000');
$low_caba = quote('C', '1000', $token);
$product = wc_get_product($id);
$product->set_weight('12');
$product->save();
list($status, $cart) = store_request('cart/update-item', array('key' => $low_caba['items'][0]['key'], 'quantity' => 2), $token);
expect(200, $status, 'Change quantity after changing weight');
expect_shipping($cart, 530300, 111363);

list($token) = new_cart('199999.99');
expect_shipping(quote('C', '1000', $token), 530300, 111363);
list($token) = new_cart('200000');
expect_shipping(quote('C', '1000', $token), 0, 0);
list($fallback_token) = new_cart('199999.99');
$unrated = quote('B', '9999', $fallback_token);
expect_shipping($unrated, 1495000, 313950);
expect_shipping(quote('C', '1000', $token), 0, 0);
list($status, $cart) = store_request('cart/apply-coupon', array('code' => 'shipping-test-discount'), $token);
expect(200, $status, 'Apply coupon');
expect_shipping($cart, 530300, 111363);

list($token) = new_cart('199999.99');
$bahia = quote('B', '8000', $token);
expect_shipping($bahia, 1200000, 252000);
$fallback_gba = quote('B', '1755', $token);
expect_shipping($fallback_gba, 1495000, 313950);
expect_shipping(quote('B', '1601', $token), 1171350, 245984);
expect_shipping(quote('B', '1603', $token), 1023850, 215009);
expect_shipping(quote('B', '1605', $token), 1098850, 230759);
expect_shipping(quote('B', '1607', $token), 1230900, 258489);
$corrientes = quote('W', '', $token);
expect_shipping($corrientes, 1066700, 224007);
$cordoba = quote('X', '', $token);
expect_shipping($cordoba, 1116700, 234507);
$catamarca = quote('K', '', $token);
expect_shipping($catamarca, 1313600, 275856);
$wrong_province = quote('C', '1804', $token);
expect(array(), $wrong_province['shipping_rates'][0]['shipping_rates'] ?? array(), 'GBA postcode entered as CABA');

list($token) = new_cart('40000');
$local = quote('B', '1708', $token);
$checkout = array(
    'shipping_address' => address('B', '1878'), 'billing_address' => address('B', '1878', true),
    'payment_method' => 'bacs',
    'extensions' => array('horizon-fit-shipping' => array(
        'confirmed_total' => $local['totals']['total_price'],
        'confirmed_shipping' => '1025717',
    )),
);
list($status, $body) = store_request('checkout', $checkout, $token);
expect(409, $status, 'Reject stale price before payment: ' . wp_json_encode($body['message'] ?? ''));
expect('hf_checkout_shipping_changed', $body['code'], 'Requote error');

$regional = quote('B', '1878', $token);
$checkout['extensions']['horizon-fit-shipping'] = array(
    'confirmed_total' => $regional['totals']['total_price'],
    'confirmed_shipping' => '1633500',
);
list($status, $body) = store_request('checkout', $checkout, $token);
expect(200, $status, 'Place offline test order: ' . wp_json_encode($body['message'] ?? ''));
$order = wc_get_order($body['order_id']);
expect('13500.00', wc_format_decimal($order->get_shipping_total(), 2), 'Saved shipping net');
expect('2835.00', wc_format_decimal($order->get_shipping_tax(), 2), 'Saved shipping IVA');
expect($regional['totals']['total_price'], (string) wc_add_number_precision((float) $order->get_total()), 'Saved order total');

list($token) = new_cart('40000');
expect_shipping(quote('B', '1804', $token), 1422500, 298725);
update_option('woocommerce_shipping_tax_class', 'inherit');
try {
    $without_tax = quote('B', '1804', $token);
    expect(array(), $without_tax['shipping_rates'][0]['shipping_rates'] ?? array(), 'Invalidate cached quote when tax is unverified');
} finally {
    update_option('woocommerce_shipping_tax_class', 'transter-shipping');
}
$conflicting_zones = array_merge($postal_zones, array(array('province' => 'B', 'postcode' => '1804', 'zone' => 'regional')));
file_put_contents($postal_file, wp_json_encode($conflicting_zones));
try {
    $conflicted = quote('B', '1804', $token);
    expect(array(), $conflicted['shipping_rates'][0]['shipping_rates'] ?? array(), 'Reject conflicting map');
} finally {
    file_put_contents($postal_file, wp_json_encode($postal_zones));
}
expect_shipping(quote('B', '1804', $token), 1422500, 298725);

// Exercise the actual committed postal map, including missing former GBA
// entries, the fixed interior rate and a CP shared by two GBA rings.
file_put_contents($postal_file, file_get_contents('/repo/ops/transter-zones.json'));
$actual_zones = hf_commerce_transter_postal_zones();
foreach ($actual_zones['postal']['B'] as $cp => $zone) {
    $resolved = hf_commerce_transter_quote(address('B', $cp));
    expect(hf_commerce_transter_net_rates()[$zone], $resolved['cost'] ?? null, 'Mapped BA postcode ' . $cp);
}
foreach (WC()->countries->get_states('AR') as $province => $label) {
    if (in_array($province, array('B', 'C'), true)) {
        continue;
    }
    expect(true, hf_commerce_transter_quote(address($province, '')) !== null, 'Province quote ' . $province);
}
foreach (array(
    array('B', '1832', 847700, 178017),
    array('B', '1642', 847700, 178017),
    array('B', '1648', 1350000, 283500),
    array('B', '1744', 1350000, 283500),
    array('B', '8000', 1200000, 252000),
) as list($province, $cp, $net, $tax)) {
    expect_shipping(quote($province, $cp, $token), $net, $tax);
}
$shared = quote('B', '1804', $token);
expect_shipping($shared, 1422500, 298725);
expect_shipping(quote('B', 'B1804ABC', $token), 1422500, 298725);
foreach (array(
    '1731', '1735', '1737', '1741', '1755', '1759', '1765', '1768',
    '1770', '1772', '1778', '1980', '1981', '1982', '1983', '1985',
    '1986', '2763', '2764', '2801', '2802', '2805', '2806', '2808',
    '2812', '2813', '2814', '2815', '6601', '6608', '6703', '6712',
    '7130', '7220', '7223', '7226', '7228', '7247',
) as $possible_gba_cp) {
    expect(14950, hf_commerce_transter_quote(address('B', $possible_gba_cp))['cost'] ?? null, 'GBA fallback is never interior: ' . $possible_gba_cp);
}
$unknown = quote('B', '9999', $token);
expect(false, $unknown['extensions']['horizon-fit-shipping']['unmapped_ba_postcode'], 'Unknown BA postcode uses GBA fallback');

echo "PASS: legacy, five zones, CPA precedence, postal recalc, fixed weight, free shipping, coupons, stale quote, persisted order, invalid tax and conflicting map.\n";
