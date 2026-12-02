<?php

/**
 * Deterministic Transter contract simulator for isolated WordPress E2E tests.
 * It never performs HTTP and has no production credentials.
 */
class HF_Transter_Test_Simulator {
    private $get_order_responses = array();
    private $create_response;
    private $sku_responses = array();
    private $calls = array();
    private $external_http_calls = 0;

    public function __construct() {
        $this->create_response = $this->http_json(array('code' => 200, 'id' => 'SIM-REMOTE-001', 'message' => 'simulated create'));
    }

    public function queue_get_order($body, $http_code = 200) {
        $this->get_order_responses[] = $this->http_json($body, $http_code);
        return $this;
    }

    public function queue_get_order_raw($raw_body, $http_code = 200) {
        $this->get_order_responses[] = array(
            'headers' => array('content-type' => 'application/json'),
            'body' => (string) $raw_body,
            'response' => array('code' => (int) $http_code, 'message' => 'simulated'),
            'cookies' => array(),
        );
        return $this;
    }

    public function queue_get_order_error($message) {
        $this->get_order_responses[] = new WP_Error('simulated_transport', (string) $message);
        return $this;
    }

    public function set_create_response($body, $http_code = 200) {
        $this->create_response = $this->http_json($body, $http_code);
        return $this;
    }

    public function set_sku_response($sku, $body, $http_code = 200) {
        $this->sku_responses[(string) $sku] = $this->http_json($body, $http_code);
        return $this;
    }

    public function transport($response, $method, $payload, $endpoint) {
        if ($endpoint !== 'https://www.transter.com.ar/wp-content/plugins/transter-api/') {
            throw new RuntimeException('Simulator recibió un endpoint inesperado.');
        }
        $method = strtoupper((string) $method);
        $this->calls[] = array('method' => $method, 'payload' => $payload);
        if ($method === 'DELETE') {
            throw new RuntimeException('El simulador bloqueó una cancelación durante el E2E.');
        }

        $model = isset($payload['modelo']) ? (string) $payload['modelo'] : '';
        if ($model === 'GetSKU') {
            $sku = (string) ($payload['sku'] ?? '');
            return $this->sku_responses[$sku] ?? $this->http_json(array('code' => 200, 'message' => 'simulated sku ok'));
        }
        if ($model === 'GetOrden') {
            return array_shift($this->get_order_responses) ?: $this->http_json(array('code' => 506, 'message' => 'simulated order not found'));
        }
        if ($model === 'GetInventario') {
            return $this->http_json(array('code' => 200, 'items' => array()));
        }
        return $this->create_response;
    }

    public function calls() {
        return $this->calls;
    }

    public function external_http_calls() {
        return $this->external_http_calls;
    }

    private function http_json($body, $http_code = 200) {
        return array(
            'headers' => array('content-type' => 'application/json'),
            'body' => wp_json_encode($body),
            'response' => array('code' => (int) $http_code, 'message' => 'simulated'),
            'cookies' => array(),
        );
    }
}
