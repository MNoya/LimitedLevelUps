export const fetchFirstJson = async <T>(urls: string[]): Promise<T> => {
  let failure: unknown;
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`${url} failed with ${response.status}`);
      }
      return (await response.json()) as T;
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
};
