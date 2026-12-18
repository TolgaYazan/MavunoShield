const pool = 'http://127.0.0.1:8227';
const farmer = 'http://127.0.0.1:8237';
const POOL_PK = '0283d87209b7eda0af4ed1df94e36aec54a6163755d7ce061dbfcefdf595f5491e';
const FARMER_PK = '03c96fa2f8970e1faed7b6831d3064fdf358d6ad58f3064962294bea47ac835e9d';
const RUSD = { code_hash: '0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a', hash_type: 'type', args: '0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b996439b'.replace('b559984394','b559985264394') };
async function rpc(url, method, params = []) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}
(async () => {
  // fix RUSD args literal clearly from config
  RUSD.args = '0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b';
  console.log('connect pool->farmer', await rpc(pool, 'connect_peer', [{ pubkey: FARMER_PK, address: '/ip4/127.0.0.1/tcp/8238', save: false }]));
  console.log('connect farmer->pool', await rpc(farmer, 'connect_peer', [{ pubkey: POOL_PK, address: '/ip4/127.0.0.1/tcp/8228', save: false }]));
  console.log('pool peers', (await rpc(pool, 'list_peers', [])).peers.map(p => p.pubkey));
  console.log('farmer peers', (await rpc(farmer, 'list_peers', [])).peers.map(p => p.pubkey));
  console.log('open farmer->pool 2 RUSD', await rpc(farmer, 'open_channel', [{ pubkey: POOL_PK, funding_amount: '0x' + (200000000).toString(16), public: false, one_way: true, funding_udt_type_script: RUSD }]));
  console.log('open pool->farmer 19.5 RUSD', await rpc(pool, 'open_channel', [{ pubkey: FARMER_PK, funding_amount: '0x' + (1950000000).toString(16), public: false, one_way: true, funding_udt_type_script: RUSD }]));
})().catch(e => { console.error(e); process.exit(1); });
