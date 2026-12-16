import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(process.cwd());

function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && line.includes('=')).map((line) => {
    const index = line.indexOf('=');
    return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')];
  }));
}

const fileEnv = { ...readEnvFile(path.join(ROOT, '.env')), ...readEnvFile(path.join(ROOT, '.env.local')) };
for (const [key, value] of Object.entries(fileEnv)) if (process.env[key] === undefined) process.env[key] = value;

function ensureVerifyToken() {
  if (process.env.WHATSAPP_VERIFY_TOKEN || process.env.META_VERIFY_TOKEN) return process.env.WHATSAPP_VERIFY_TOKEN || process.env.META_VERIFY_TOKEN;
  const file = path.join(ROOT, '.env.local');
  const token = crypto.randomBytes(24).toString('base64url');
  const prefix = fs.existsSync(file) && fs.readFileSync(file, 'utf8').length ? '\n' : '';
  fs.writeFileSync(file, `${fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\s+$/, '') : ''}${prefix}WHATSAPP_VERIFY_TOKEN=${token}\n`, { encoding: 'utf8' });
  process.env.WHATSAPP_VERIFY_TOKEN = token;
  return token;
}

const env = (name, fallback = '') => process.env[name] ?? fallback;
const first = (...names) => names.map((name) => env(name)).find(Boolean) || '';

export const config = {
  root: ROOT,
  port: Number(env('PORT', '3030')),
  webhookPort: Number(env('WHATSAPP_WEBHOOK_PORT', '3031')),
  adminToken: env('ADMIN_TOKEN'),
  adminUsername: env('ADMIN_USERNAME'),
  adminPassword: env('ADMIN_PASSWORD'),
  adminPasswordHash: env('ADMIN_PASSWORD_HASH'),
  authSessionSecret: env('AUTH_SESSION_SECRET'),
  authCookieName: env('AUTH_COOKIE_NAME', 'hf_admin_session'),
  allowLegacyAdminToken: env('ALLOW_LEGACY_ADMIN_TOKEN', env('NODE_ENV') === 'production' ? 'false' : 'true').toLowerCase() === 'true',
  tenantId: env('TENANT_ID', 'horizon-fit'),
  debounceMs: Number(env('MESSAGE_DEBOUNCE_MS', '750')),
  allowUnsignedWebhooks: env('ALLOW_UNSIGNED_WEBHOOKS', 'false') === 'true',
  aiProvider: env('AI_PROVIDER', 'mock').toLowerCase(),
  openaiApiKey: env('OPENAI_API_KEY'),
  openaiModel: env('OPENAI_MODEL', 'gpt-6-luna').trim() || 'gpt-6-luna',
  openaiFallbackModel: env('OPENAI_FALLBACK_MODEL', 'gpt-6.1-terra').trim(),
  wooCommerce: {
    storeUrl: env('WC_STORE_URL'),
    publicStoreUrl: env('PUBLIC_STORE_URL'),
    publicProductPath: env('PUBLIC_PRODUCT_PATH', '/producto/'),
    sizeLinksReady: env('WC_SIZE_LINKS_READY') === 'true',
    consumerKey: env('WC_CONSUMER_KEY'),
    consumerSecret: env('WC_CONSUMER_SECRET'),
    apiVersion: env('WC_API_VERSION', 'wc/v3'),
    timeoutMs: Number(env('WC_TIMEOUT_MS', '12000')),
  },
  instagram: {
    apiMode: env('INSTAGRAM_API_MODE', 'instagram_login'),
    accessToken: env('INSTAGRAM_ACCESS_TOKEN'),
    accountId: first('INSTAGRAM_ACCOUNT_ID', 'INSTAGRAM_BUSINESS_ACCOUNT_ID'),
    verifyToken: env('INSTAGRAM_VERIFY_TOKEN'),
    graphApiVersion: first('INSTAGRAM_GRAPH_API_VERSION', 'META_GRAPH_API_VERSION') || 'v27.0',
  },
  messenger: {
    pageAccessToken: env('MESSENGER_PAGE_ACCESS_TOKEN'),
    pageId: env('MESSENGER_PAGE_ID'),
    verifyToken: env('MESSENGER_VERIFY_TOKEN'),
    graphApiVersion: first('MESSENGER_GRAPH_API_VERSION', 'META_GRAPH_API_VERSION') || 'v27.0',
  },
  webchat: {
    allowedOrigins: env('WEBCHAT_ALLOWED_ORIGINS', 'http://localhost:3030').split(',').map((origin) => origin.trim()).filter(Boolean),
    rateLimitPerMinute: Number(env('WEBCHAT_RATE_LIMIT_PER_MINUTE', '30')),
  },
  telegram: {
    botToken: env('TELEGRAM_BOT_TOKEN'),
    chatId: env('TELEGRAM_ALERT_CHAT_ID'),
    enabled: env('TELEGRAM_ALERTS_ENABLED', 'false').toLowerCase() === 'true',
    dashboardUrl: env('TELEGRAM_ALERT_URL', env('PUBLIC_DASHBOARD_URL', '')),
    reminderMinutes: Number(env('TELEGRAM_REMINDER_MINUTES', '15')),
  },
  meta: {
    appId: env('META_APP_ID'),
    appSecret: env('META_APP_SECRET'),
    graphApiVersion: first('META_GRAPH_API_VERSION', 'META_API_VERSION') || 'v27.0',
    accessToken: first('WHATSAPP_ACCESS_TOKEN', 'META_ACCESS_TOKEN'),
    phoneNumberId: first('WHATSAPP_PHONE_NUMBER_ID', 'META_PHONE_NUMBER_ID'),
    businessAccountId: first('WHATSAPP_BUSINESS_ACCOUNT_ID', 'META_WABA_ID'),
    verifyToken: ensureVerifyToken(),
    autoReplyEnabled: env('WHATSAPP_AUTOREPLY_ENABLED', 'true').toLowerCase() === 'true',
    controlledMode: env('WHATSAPP_CONTROLLED_MODE', 'false').toLowerCase() === 'true',
    allowedRecipients: env('WHATSAPP_ALLOWED_RECIPIENTS').split(',').map((value) => value.trim()).filter(Boolean),
  },
};

export const isMetaConfigured = () => Boolean(config.meta.accessToken && config.meta.phoneNumberId);
export const isOpenAIConfigured = () => Boolean(config.openaiApiKey);

const partialGroup = (names, values) => {
  const configured = names.filter((name) => Boolean(values[name]));
  return {
    configured: configured.length === names.length,
    partial: configured.length > 0 && configured.length < names.length,
    missing: names.filter((name) => !values[name]),
  };

};

export function getStartupConfigReport() {
  const whatsapp = {
    META_APP_ID: config.meta.appId,
    META_APP_SECRET: config.meta.appSecret,
    WHATSAPP_ACCESS_TOKEN: config.meta.accessToken,
    WHATSAPP_PHONE_NUMBER_ID: config.meta.phoneNumberId,
    WHATSAPP_BUSINESS_ACCOUNT_ID: config.meta.businessAccountId,
    WHATSAPP_VERIFY_TOKEN: config.meta.verifyToken,
  };
  const whatsappMissing = Object.entries(whatsapp).filter(([, value]) => !value).map(([name]) => name);
  const aiMissing = config.aiProvider === 'openai' && !config.openaiApiKey ? ['OPENAI_API_KEY'] : [];
  const instagram = partialGroup(
    ['INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_ACCOUNT_ID', 'INSTAGRAM_VERIFY_TOKEN'],
    { INSTAGRAM_ACCESS_TOKEN: config.instagram.accessToken, INSTAGRAM_ACCOUNT_ID: config.instagram.accountId, INSTAGRAM_VERIFY_TOKEN: config.instagram.verifyToken },
  );
  const messenger = partialGroup(
    ['MESSENGER_PAGE_ACCESS_TOKEN', 'MESSENGER_PAGE_ID', 'MESSENGER_VERIFY_TOKEN'],
    { MESSENGER_PAGE_ACCESS_TOKEN: config.messenger.pageAccessToken, MESSENGER_PAGE_ID: config.messenger.pageId, MESSENGER_VERIFY_TOKEN: config.messenger.verifyToken },
  );
  const woocommerce = partialGroup(
    ['WC_STORE_URL', 'WC_CONSUMER_KEY', 'WC_CONSUMER_SECRET'],
    { WC_STORE_URL: config.wooCommerce.storeUrl, WC_CONSUMER_KEY: config.wooCommerce.consumerKey, WC_CONSUMER_SECRET: config.wooCommerce.consumerSecret },
  );
  const incomplete = [
    ...(instagram.partial ? [{ integration: 'instagram', missing: instagram.missing }] : []),
    ...(messenger.partial ? [{ integration: 'messenger', missing: messenger.missing }] : []),
    ...(woocommerce.partial ? [{ integration: 'woocommerce', missing: woocommerce.missing }] : []),
  ];
  const missing = [...whatsappMissing, ...aiMissing];
  return {
    ok: missing.length === 0,
    precedence: 'process.env > .env.local > .env',
    whatsapp: { ok: whatsappMissing.length === 0, missing: whatsappMissing },
    ai: { provider: config.aiProvider, configured: config.aiProvider === 'mock' || Boolean(config.openaiApiKey), missing: aiMissing },
    auth: {
      mode: config.adminUsername && (config.adminPasswordHash || config.adminPassword) && config.authSessionSecret ? 'credentials' : 'legacy_token',
      usernameConfigured: Boolean(config.adminUsername),
      passwordConfigured: Boolean(config.adminPasswordHash || config.adminPassword),
      sessionSecretConfigured: Boolean(config.authSessionSecret),
      legacyTokenAllowed: config.allowLegacyAdminToken,
    },
    optional: {
      instagram: { configured: instagram.configured, missing: instagram.configured ? [] : instagram.missing },
      messenger: { configured: messenger.configured, missing: messenger.configured ? [] : messenger.missing },
      woocommerce: { configured: woocommerce.configured, missing: woocommerce.configured ? [] : woocommerce.missing },
      telegram: { configured: Boolean(config.telegram.botToken && config.telegram.chatId), enabled: config.telegram.enabled },
    },
    missing,
    incomplete,
    warnings: [
      ...(config.aiProvider === 'mock' ? ['AI_PROVIDER=mock'] : []),
      ...(incomplete.length ? incomplete.map(({ integration }) => `${integration}_incomplete`) : []),
      ...(config.meta.autoReplyEnabled === false ? ['whatsapp_auto_reply_disabled'] : []),
      ...(config.meta.controlledMode ? ['whatsapp_controlled_mode'] : []),
      ...(config.meta.allowedRecipients.length ? [] : ['whatsapp_recipient_allowlist_empty']),
      ...(!config.adminUsername || !(config.adminPasswordHash || config.adminPassword) || !config.authSessionSecret ? ['admin_credentials_incomplete'] : []),
      ...(config.allowLegacyAdminToken ? ['legacy_admin_token_allowed'] : []),
    ],
  };
}

export function maskSecret(value) {
  if (!value) return null;
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}
