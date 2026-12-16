export const commercialCapabilities = Object.freeze({
  productSearch: true,
  productLinks: true,
  productImagesInText: false,
  nativeWhatsAppImages: false,
  sizeGuidance: true,
  policyLookup: true,
  orderLookup: true,
  humanHandoff: true,
  createCart: false,
  modifyCart: false,
  reserveStock: false,
  createOrder: false,
  applyDiscount: false,
  confirmPayment: false,
  modifyAddress: false,
  scheduleDelivery: false,
  sendFollowupNotification: false,
});

export function capabilityInstructions() {
  return `Capacidades efectivamente habilitadas: puede buscar productos en WooCommerce, compartir enlaces oficiales, consultar políticas publicadas, orientar sobre talles con la información oficial disponible, consultar pedidos cuando el cliente aporta los datos requeridos y solicitar atención humana. No puede enviar imágenes nativas por WhatsApp ni analizar fotografías recibidas todavía; si hay una imagen oficial disponible, solo puede compartir un enlace verificado y no debe pedir que suban una foto para analizarla. No puede crear ni modificar carritos, reservar stock, crear o cancelar pedidos, aplicar descuentos, confirmar pagos, modificar direcciones, programar entregas, agregar notas internas ni prometer notificaciones futuras. Al solicitar atención humana, solo debe confirmar que la derivación fue registrada; no debe afirmar que agregó datos, dejó instrucciones o contactó a alguien fuera de esa acción. Nunca ofrezcas una acción que no esté en estas capacidades.`;
}
