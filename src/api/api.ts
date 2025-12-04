export const apiFetch = async (url: string, options?: RequestInit) => {
  try {
    console.log(`Fetching: ${url} with options:`, options);
    const response = await fetch(url, options);
    console.log('Response status:', response.status);

    const rawText = await response.text();
    console.log('Raw response text:', rawText);

    if (!response.ok) {
      console.error('Response error text:', rawText);
      throw new Error(`HTTP ${response.status}: ${rawText || response.statusText}`);
    }

    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      try {
        const json = JSON.parse(rawText);
        console.log('Parsed JSON:', json);
        return json;
      } catch (e) {
        console.error('JSON parse error:', e);
        throw e;
      }
    }

    return rawText;
  } catch (error) {
    console.error('API fetch error:', error);
    throw error;
  }
};

export const getCustomerList = async (customerPage: number, customerPerPage: number) => {
  const response = await fetch('https://fastapi.simplifyth.com:8083/get_customerlist', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      customerPage,
      customerPerPage,
    }),
  });
  return response.json();
};
