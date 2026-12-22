const H='https://horizon-testnet.stellar.org', I='GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56', C='GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const get=async(u)=>{try{const r=await fetch(u);return await r.json()}catch(e){return {error:String(e)}}};
for (const [n,i] of [['blend',I],['circle',C]]) {
  const b=await get(`${H}/order_book?selling_asset_type=native&buying_asset_type=credit_alphanum4&buying_asset_code=USDC&buying_asset_issuer=${i}&limit=8`);
  console.log('V BOOK',n,'bids',JSON.stringify(b.bids?.slice(0,8).map(x=>[x.price,x.amount])),'asks',JSON.stringify(b.asks?.slice(0,8).map(x=>[x.price,x.amount])));
  const p=await get(`${H}/liquidity_pools?reserves=native,USDC:${i}`);
  console.log('V POOLS',n,JSON.stringify(p._embedded?.records?.map(x=>[x.id,x.reserves.map(r=>r.amount),x.total_trustlines])));
  for (const a of ['100','1000','5000']) { const q=await get(`${H}/paths/strict-send?source_asset_type=native&source_amount=${a}&destination_assets=USDC:${i}`); console.log('V PATH',n,a,JSON.stringify(q._embedded?.records?.slice(0,2).map(r=>[r.destination_amount,r.path.map(z=>z.asset_code)]))); }
}
for (const f of ['testnet.contracts.json','testnet.pairs.json','tokens.json']) { const j=await get(`https://raw.githubusercontent.com/soroswap/core/main/public/${f}`); console.log('V SOROSWAP',f,JSON.stringify(j).slice(0,1500)); }
