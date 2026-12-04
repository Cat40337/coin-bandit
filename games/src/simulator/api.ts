export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) throw Error((await response.json()).error || "本地服务暂时不可用");
  return response.json();
}
