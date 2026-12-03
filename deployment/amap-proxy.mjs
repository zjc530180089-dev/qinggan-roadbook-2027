const siteOrigin = 'https://zjc530180089-dev.github.io';
const siteUrl = `${siteOrigin}/qinggan-roadbook-2027/`;
const endpoint = '/_AMapService/v3/log/init';
const upstreamUrl = 'https://restapi.amap.com/v3/log/init';

function isFromRoadbook(request) {
  const origin = request.headers.get('Origin');
  const referer = request.headers.get('Referer');
  if (origin && origin !== siteOrigin) return false;
  return origin === siteOrigin || referer === `${siteOrigin}/` || Boolean(referer?.startsWith(siteUrl));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== endpoint) return new Response('Not found', {status:404});
    if (!isFromRoadbook(request)) return new Response('Forbidden', {status:403});

    const headers = {
      'Access-Control-Allow-Origin': siteOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, {status:204, headers});
    if (request.method !== 'GET') return new Response('Method not allowed', {status:405, headers});
    if (!env.AMAP_WEB_KEY || !env.AMAP_SECURITY_CODE) {
      return new Response('Map service unavailable', {status:503, headers});
    }
    if (url.searchParams.get('key') !== env.AMAP_WEB_KEY) {
      return new Response('Invalid Web Key', {status:403, headers});
    }
    const callback = url.searchParams.get('callback');
    if (callback && !/^[a-zA-Z_$][\w$]{0,100}$/.test(callback)) {
      return new Response('Invalid callback', {status:400, headers});
    }

    const upstream = new URL(upstreamUrl);
    upstream.search = url.search;
    upstream.searchParams.set('key', env.AMAP_WEB_KEY);
    upstream.searchParams.set('jscode', env.AMAP_SECURITY_CODE);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    let phase = 'fetch';
    try {
      const result = await fetch(upstream, {
        headers:{
          Referer: siteUrl,
          Origin: siteOrigin,
          'User-Agent': request.headers.get('User-Agent') || 'Mozilla/5.0',
        },
        redirect:'manual',
        signal:controller.signal,
      });
      if (!result.ok) {
        console.warn('AMap initialization returned HTTP', result.status);
        return new Response('Map service unavailable', {status:502, headers});
      }
      phase = 'decoding';
      const body = (await result.text()).trim().replace(/;$/, '');
      if (body.includes(env.AMAP_SECURITY_CODE)) {
        return new Response('Invalid map service response', {status:502, headers});
      }
      if (callback) {
        if (!body.startsWith(`${callback}(`) || !body.endsWith(')')) {
          return new Response('Invalid map service response', {status:502, headers});
        }
        const data = JSON.parse(body.slice(callback.length + 1, -1));
        headers['Content-Type'] = 'application/javascript; charset=utf-8';
        return new Response(`${callback}(${JSON.stringify(data)});`, {status:result.status, headers});
      }
      headers['Content-Type'] = 'application/json; charset=utf-8';
      return new Response(JSON.stringify(JSON.parse(body)), {status:result.status, headers});
    } catch (error) {
      console.warn('AMap initialization failed', phase, error.name);
      return new Response('Map service unavailable', {status:502, headers});
    } finally {
      clearTimeout(timeout);
    }
  },
};
