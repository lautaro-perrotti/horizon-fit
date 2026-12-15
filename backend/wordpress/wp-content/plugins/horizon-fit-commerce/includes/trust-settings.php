<?php
/**
 * Barra de confianza (trust-bar) - página de ajustes en wp-admin.
 * Edita los 4 items de la home y los 3 bloques informativos de la PDP.
 */

if (!defined('ABSPATH')) {
    exit;
}

function hf_trust_defaults() {
    return [
        'items' => [
            ['title' => 'ENVÍOS GRATIS A TODO EL PAÍS', 'description' => 'Con compras desde $200.000'],
            ['title' => '3 Y 6 CUOTAS SIN INTERÉS', 'description' => 'A partir de $70.000 y $150.000 respectivamente'],
            ['title' => 'Cambios fáciles', 'description' => '30 días corridos desde tu compra'],
            ['title' => 'Atención personalizada', 'description' => 'Te acompañamos antes y después de tu compra'],
        ],
        'pdpItems' => [
            [
                'title' => 'ENVÍOS',
                'descriptionHtml' => 'Envíos a todo el país con opciones disponibles en checkout.',
            ],
            [
                'title' => 'CAMBIOS Y DEVOLUCIONES',
                'descriptionHtml' => '¿Necesitás hacer tu devolución? Tenés hasta 30 días corridos para realizarla. Comunicate con nosotros.',
            ],
            [
                'title' => '3 Y 6 CUOTAS SIN INTERÉS',
                'descriptionHtml' => 'Cuotas sin interés con las tarjetas habilitadas en el checkout. <a href="/medios-de-pago/">Ver medios de pago</a>.',
            ],
        ],
    ];
}

function hf_trust_section_id() {
    $sections = get_posts([
        'post_type'   => 'hf_page_section',
        'meta_key'    => '_hf_section_type',
        'meta_value'  => 'trust-bar',
        'numberposts' => 1,
        'fields'      => 'ids',
    ]);
    return !empty($sections) ? (int) $sections[0] : 0;
}

// Crea la sección trust-bar si no existe (vinculada a la home).
function hf_trust_ensure_section() {
    $id = hf_trust_section_id();
    if ($id) {
        return $id;
    }

    $home = get_posts([
        'post_type'   => 'hf_page',
        'name'        => 'home',
        'numberposts' => 1,
        'fields'      => 'ids',
    ]);
    $page_id = !empty($home) ? (int) $home[0] : 0;

    $id = wp_insert_post([
        'post_type'   => 'hf_page_section',
        'post_status' => 'publish',
        'post_title'  => 'Sección: trust-bar',
    ]);

    if ($id && !is_wp_error($id)) {
        update_post_meta($id, '_hf_section_type', 'trust-bar');
        update_post_meta($id, '_hf_page_id', $page_id);
        update_post_meta($id, '_hf_section_order', 9);
        update_post_meta($id, '_hf_section_visible', 1);
        update_post_meta($id, '_hf_section_settings', wp_json_encode(hf_trust_defaults(), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        return $id;
    }

    return 0;
}
add_action('init', 'hf_trust_ensure_section', 20);

function hf_trust_ensure_pdp_defaults() {
    $id = hf_trust_ensure_section();
    if (!$id) {
        return;
    }

    $raw = get_post_meta($id, '_hf_section_settings', true);
    $settings = [];
    if (is_string($raw) && $raw !== '') {
        $decoded = json_decode($raw, true);
        if (is_array($decoded)) {
            $settings = $decoded;
        }
    }

    if (!empty($settings['pdpItems']) && is_array($settings['pdpItems'])) {
        return;
    }

    $defaults = hf_trust_defaults();
    $settings['items'] = !empty($settings['items']) && is_array($settings['items'])
        ? $settings['items']
        : $defaults['items'];
    $settings['pdpItems'] = $defaults['pdpItems'];

    update_post_meta($id, '_hf_section_settings', wp_json_encode($settings, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    if (function_exists('hf_regenerate_sections_cache')) {
        hf_regenerate_sections_cache();
    }
}
add_action('init', 'hf_trust_ensure_pdp_defaults', 30);

function hf_trust_get_settings() {
    $id = hf_trust_section_id();
    $saved = [];

    if ($id) {
        $raw = get_post_meta($id, '_hf_section_settings', true);
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) {
                $saved = $decoded;
            }
        }
    }

    $defaults = hf_trust_defaults();

    $items = !empty($saved['items']) && is_array($saved['items']) ? $saved['items'] : $defaults['items'];
    $pdp_items = !empty($saved['pdpItems']) && is_array($saved['pdpItems']) ? $saved['pdpItems'] : $defaults['pdpItems'];

    // Migra la política anterior sin pisar futuras ediciones que ya utilicen
    // los importes y plazos vigentes.
    if (isset($items[0]) && (
        stripos((string) ($items[0]['title'] ?? ''), '$150.000') !== false
        || stripos((string) ($items[0]['description'] ?? ''), '$150.000') !== false
        || strcasecmp(trim((string) ($items[0]['description'] ?? '')), 'Con opciones disponibles en checkout') === 0
    )) {
        $items[0] = $defaults['items'][0];
    }
    if (isset($items[1]) && (
        stripos((string) ($items[1]['title'] ?? ''), '3 Y 6 CUOTAS') !== false
        || stripos((string) ($items[1]['title'] ?? ''), '$60.000') !== false
        || stripos((string) ($items[1]['description'] ?? ''), 'tarjetas habilitadas') !== false
        || strcasecmp(trim((string) ($items[1]['description'] ?? '')), '6 cuotas sin interés desde $150.000') === 0
    )) {
        $items[1] = $defaults['items'][1];
    }
    if (isset($items[2]) && (
        stripos((string) ($items[2]['description'] ?? ''), '6 meses') === false
        || strcasecmp(trim((string) ($items[2]['description'] ?? '')), 'Tenés 6 meses para cambios y 15 días para devoluciones') === 0
    )) {
        $items[2] = $defaults['items'][2];
    }
    if (isset($pdp_items[0]) && stripos((string) ($pdp_items[0]['descriptionHtml'] ?? ''), '$150.000') !== false) {
        $pdp_items[0] = $defaults['pdpItems'][0];
    }
    if (isset($pdp_items[1]) && (
        stripos((string) ($pdp_items[1]['descriptionHtml'] ?? ''), '30 días corridos') === false
        || stripos((string) ($pdp_items[1]['descriptionHtml'] ?? ''), '15 días') !== false
    )) {
        $pdp_items[1] = $defaults['pdpItems'][1];
    }
    if (isset($pdp_items[2]) && (stripos((string) ($pdp_items[2]['title'] ?? ''), '$60.000') !== false || stripos((string) ($pdp_items[2]['title'] ?? ''), '$150.000') !== false)) {
        $pdp_items[2] = $defaults['pdpItems'][2];
    }

    return ['items' => $items, 'pdpItems' => $pdp_items];
}

function hf_commerce_render_trust_settings_page() {
    if (!current_user_can('manage_woocommerce')) {
        return;
    }

    $saved_notice = false;

    if (!empty($_POST['hf_trust_submit'])) {
        check_admin_referer('hf_trust_action');
        $p = wp_unslash($_POST);

        $titles = array_map('sanitize_text_field', (array) ($p['trust_title'] ?? []));
        $descs = array_map('sanitize_text_field', (array) ($p['trust_desc'] ?? []));
        $items = [];
        for ($i = 0; $i < 4; $i++) {
            $items[] = [
                'title' => $titles[$i] ?? '',
                'description' => $descs[$i] ?? '',
            ];
        }

        $pdp_titles = array_map('sanitize_text_field', (array) ($p['pdp_trust_title'] ?? []));
        $pdp_descs = (array) ($p['pdp_trust_desc'] ?? []);
        $pdp_items = [];
        for ($i = 0; $i < 3; $i++) {
            $pdp_items[] = [
                'title' => $pdp_titles[$i] ?? '',
                'descriptionHtml' => wp_kses_post($pdp_descs[$i] ?? ''),
            ];
        }

        $id = hf_trust_ensure_section();
        if ($id) {
            update_post_meta($id, '_hf_section_settings', wp_json_encode([
                'items' => $items,
                'pdpItems' => $pdp_items,
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

            if (function_exists('hf_regenerate_sections_cache')) {
                hf_regenerate_sections_cache();
            }

            $saved_notice = true;
        }
    }

    $s = hf_trust_get_settings();
    ?>
    <div class="wrap">
        <h1><?php esc_html_e('Barra de confianza', 'horizon-fit-commerce'); ?></h1>
        <?php if ($saved_notice) : ?>
            <div class="notice notice-success"><p><?php esc_html_e('Barra de confianza guardada.', 'horizon-fit-commerce'); ?></p></div>
        <?php endif; ?>

        <form method="post">
            <?php wp_nonce_field('hf_trust_action'); ?>

            <h2><?php esc_html_e('Home - Barra de confianza', 'horizon-fit-commerce'); ?></h2>
            <p class="description"><?php esc_html_e('Los 4 bloques que aparecen en la home. Editá el título y la descripción de cada uno.', 'horizon-fit-commerce'); ?></p>
            <table class="form-table">
                <?php for ($i = 0; $i < 4; $i++) :
                    $item = $s['items'][$i] ?? ['title' => '', 'description' => '']; ?>
                    <tr>
                        <th scope="row"><label><?php echo esc_html('Bloque ' . ($i + 1)); ?></label></th>
                        <td>
                            <input type="text" name="trust_title[]" value="<?php echo esc_attr($item['title']); ?>" placeholder="Título" style="width:100%;max-width:620px;margin-bottom:6px;"><br>
                            <input type="text" name="trust_desc[]" value="<?php echo esc_attr($item['description']); ?>" placeholder="Descripción" style="width:100%;max-width:620px;">
                        </td>
                    </tr>
                <?php endfor; ?>
            </table>

            <h2><?php esc_html_e('Producto - Bloques debajo de comprar', 'horizon-fit-commerce'); ?></h2>
            <p class="description"><?php esc_html_e('Estos 3 bloques aparecen en la página de producto. El texto acepta links HTML simples.', 'horizon-fit-commerce'); ?></p>
            <table class="form-table">
                <?php for ($i = 0; $i < 3; $i++) :
                    $item = $s['pdpItems'][$i] ?? ['title' => '', 'descriptionHtml' => '']; ?>
                    <tr>
                        <th scope="row"><label><?php echo esc_html('Bloque producto ' . ($i + 1)); ?></label></th>
                        <td>
                            <input type="text" name="pdp_trust_title[]" value="<?php echo esc_attr($item['title']); ?>" placeholder="Título" style="width:100%;max-width:620px;margin-bottom:6px;"><br>
                            <textarea name="pdp_trust_desc[]" rows="3" placeholder="Texto" style="width:100%;max-width:620px;"><?php echo esc_textarea($item['descriptionHtml']); ?></textarea>
                        </td>
                    </tr>
                <?php endfor; ?>
            </table>

            <p class="submit">
                <button type="submit" name="hf_trust_submit" value="1" class="button button-primary"><?php esc_html_e('Guardar', 'horizon-fit-commerce'); ?></button>
            </p>
        </form>
    </div>
    <?php
}
