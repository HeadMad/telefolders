// Mini App endpoint caller. Telegram.WebApp.Serverless.call attaches the
// platform-verified init data; rawCall is the local/mock fallback.

let tg = null;

export async function init() {
  tg = window.Telegram?.WebApp || null;
  try {
    tg?.ready?.();
    tg?.expand?.();
  } catch {
    // older clients
  }
}

function endpointError(description, extra = {}) {
  const err = new Error(description || 'Request failed');
  Object.assign(err, extra);
  return err;
}

async function rawCall(name, input) {
  const res = await fetch(`/api/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input ?? {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw endpointError(data?.description || `Request failed (${res.status})`, {
      code: data?.parameters?.code,
      type: data?.error_type,
      status: res.status,
    });
  }
  return data.result;
}

export function call(name, input = {}) {
  if (typeof tg?.Serverless?.call === 'function') {
    return new Promise((resolve, reject) => {
      tg.Serverless.call(name, input ?? {}, (err, result) => {
        if (err) {
          reject(
            endpointError(err.message, {
              code: err.parameters?.code,
              type: err.type,
              status: err.status,
            }),
          );
        } else {
          resolve(result);
        }
      });
    });
  }
  return rawCall(name, input);
}

export async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      const status = err?.status;
      const retryable = !status || status === 429 || status >= 500;
      if (!retryable || attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    }
  }
  throw lastErr;
}
