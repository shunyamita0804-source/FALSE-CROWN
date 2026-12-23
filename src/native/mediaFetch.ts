/**
 * アプリの中のファイルは Capacitor が capacitor:// で渡す。音のファイル（mp3・m4a など）だけは HTTP の状態番号の無い応答で返るため、
 * fetch の Response.ok が偽になり、効果音と声が「読めなかった」扱いで鳴らない。中身は届いているので、200 の応答に包み直す。
 */
export async function asOk(res: Response): Promise<Response> {
  if (res.ok || res.status !== 0 || res.type === 'opaque' || res.type === 'error') return res;
  return new Response(await res.arrayBuffer(), { status: 200, headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/octet-stream' } });
}

export function installMediaFetch(): void {
  const raw = window.fetch.bind(window);
  window.fetch = async (input, init) => asOk(await raw(input, init));
}
