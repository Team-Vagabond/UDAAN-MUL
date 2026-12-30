// Every value is checked when it is used, not when this file loads, so one
// missing satellite or LLM key cannot break pages that never touch it.
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}`);
  return v;
}

const opt = (name: string, fallback = '') => process.env[name] || fallback;

export const env = {
  get supabaseUrl() { return req('NEXT_PUBLIC_SUPABASE_URL'); },
  get supabaseAnonKey() { return req('NEXT_PUBLIC_SUPABASE_ANON_KEY'); },
  get supabaseServiceKey() { return req('SUPABASE_SERVICE_ROLE_KEY'); },

  get llmBaseUrl() { return req('LLM_BASE_URL'); },
  get llmApiKey() { return req('LLM_API_KEY'); },
  get llmModelFast() { return opt('LLM_MODEL_FAST', 'deepseek-ai/deepseek-v4.1-flash'); },
  get llmModelFrontier() { return opt('LLM_MODEL_FRONTIER', 'deepseek-ai/deepseek-v4.1-flash'); },

  get llmFallbackBaseUrl() { return opt('LLM_FALLBACK_BASE_URL'); },
  get llmFallbackApiKey() { return opt('LLM_FALLBACK_API_KEY'); },
  get llmFallbackModel() { return opt('LLM_FALLBACK_MODEL'); },

  // test SMS through your own Android phone: optional
  get textbeeApiKey() { return opt('TEXTBEE_API_KEY'); },
  get textbeeDeviceId() { return opt('TEXTBEE_DEVICE_ID'); },
  get smsTestNumber() { return opt('SMS_TEST_NUMBER'); },

  get hasSatellite() { return !!(process.env.SH_CLIENT_ID && process.env.SH_CLIENT_SECRET); },
  get shClientId() { return req('SH_CLIENT_ID'); },
  get shClientSecret() { return req('SH_CLIENT_SECRET'); },
  get shTokenUrl() { return opt('SH_TOKEN_URL', 'https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token'); },
  get shApiUrl() { return opt('SH_API_URL', 'https://sh.dataspace.copernicus.eu/api/v1'); },
};
