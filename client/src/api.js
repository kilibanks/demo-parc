// sessionStorage: each browser tab keeps its own login, which also suits shared counter computers.
const KEY = 'mzigo-token';
export const getToken = () => sessionStorage.getItem(KEY);
export const setToken = (token) =>
  token ? sessionStorage.setItem(KEY, token) : sessionStorage.removeItem(KEY);

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(getToken() && { Authorization: `Bearer ${getToken()}` }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  if (response.status === 401 && getToken() && !path.startsWith('/auth/login')) {
    setToken(null);
    window.location.assign('/login');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body = {}) => request('POST', path, body),
  delete: (path) => request('DELETE', path),
};

export async function downloadRegister() {
  const response = await fetch('/api/transport/register.csv', {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!response.ok) throw new Error('Could not download the register.');
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: 'parcel-register.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
