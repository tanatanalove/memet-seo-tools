/**
 * DataForSEO provider adapter for real keyword volume, CPC, and difficulty data.
 * Never fabricates metrics when credentials are not configured.
 */

export function isDataForSeoConfigured(env) {
  return Boolean(env?.DATAFORSEO_LOGIN && env?.DATAFORSEO_PASSWORD);
}

export async function fetchDataForSeoKeywordSuggestions(
  env,
  { seedKeyword, locationCode = 2360 /* Indonesia */, languageCode = 'id', limit = 30 },
  fetchImpl = fetch,
) {
  if (!isDataForSeoConfigured(env)) {
    return {
      ok: false,
      configured: false,
      provider: 'none',
      status: 'PROVIDER_NOT_CONFIGURED',
      items: [],
    };
  }

  const authHeader = 'Basic ' + btoa(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`);
  const body = [
    {
      keyword: seedKeyword,
      location_code: locationCode,
      language_code: languageCode,
      include_seed_keyword: true,
      limit: Math.min(Math.max(Number(limit) || 30, 5), 50),
    },
  ];

  const resp = await fetchImpl('https://api.dataforseo.com/v3/dataforseo_labs/google/keyword_suggestions/live', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    return {
      ok: false,
      configured: true,
      provider: 'dataforseo',
      status: 'PROVIDER_API_ERROR',
      httpStatus: resp.status,
      items: [],
    };
  }

  const json = await resp.json();
  const taskItems = json?.tasks?.[0]?.result?.[0]?.items || [];
  const items = taskItems.map((entry) => {
    const kwInfo = entry?.keyword_info || {};
    const kwProps = entry?.keyword_properties || {};
    const intentInfo = entry?.search_intent_info || {};
    return {
      keyword: entry?.keyword || '',
      searchVolume: typeof kwInfo.search_volume === 'number' ? kwInfo.search_volume : null,
      cpc: typeof kwInfo.cpc === 'number' ? kwInfo.cpc : null,
      competition: typeof kwInfo.competition === 'number' ? kwInfo.competition : null,
      keywordDifficulty: typeof kwProps.keyword_difficulty === 'number' ? kwProps.keyword_difficulty : null,
      providerIntent: intentInfo.main_intent || null,
      source: 'DATAFORSEO',
    };
  }).filter((i) => i.keyword);

  return {
    ok: true,
    configured: true,
    provider: 'dataforseo',
    status: 'LIVE',
    items,
  };
}
