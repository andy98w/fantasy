import { createPool } from "./postgres";
import type { NbaGame } from "./nba";
import type { GameRegistry } from "./nba-fallback";
export class PublicNbaStore implements GameRegistry {
  private pool:ReturnType<typeof createPool>;
  private ready?:Promise<unknown>;
  constructor(url:string|ReturnType<typeof createPool>) { this.pool=typeof url==="string"?createPool({connectionString:url,max:2,connectionTimeoutMillis:5000,statement_timeout:5000}):url; }
  private init() {
    return this.ready??=(async()=>{
      const c=await this.pool.connect();
      try {
        await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext('public-nba-schema'))");
        await c.query(`CREATE TABLE IF NOT EXISTS public_nba_resources (key text PRIMARY KEY,payload jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now())`);
        await c.query("COMMIT");
      }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
    })().catch(e=>{this.ready=undefined;throw e;});
  }
  async readResource(key:string):Promise<unknown|null> {
    await this.init(); const result=await this.pool.query("SELECT payload FROM public_nba_resources WHERE key=$1",[key]);return result.rows[0]?.payload??null;
  }
  async saveResource(key:string,payload:unknown) {
    await this.init();await this.pool.query("INSERT INTO public_nba_resources(key,payload) VALUES($1,$2::jsonb) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,updated_at=now()",[key,JSON.stringify(payload)]);
  }
  async claim(key:string,ttl:number) {
    await this.init();
    const result=await this.pool.query(`INSERT INTO public_nba_resources(key,payload) VALUES($1,'null'::jsonb)
      ON CONFLICT(key) DO UPDATE SET updated_at=now() WHERE public_nba_resources.updated_at < now()-$2*interval '1 millisecond' RETURNING key`,[key,ttl]);
    return !!result.rowCount;
  }
  async read(id:string):Promise<NbaGame|null> {
    const value=await this.readResource(`game:${id}`) as NbaGame|null;
    if(!value||value.id!==id||!Number.isFinite(Date.parse(value.startsAt))||!value.home?.abbrev||!value.away?.abbrev) return null;
    return value;
  }
  async save(games:NbaGame[]) {
    if(!games.length)return;
    await this.init();
    await this.pool.query(`INSERT INTO public_nba_resources(key,payload) SELECT 'game:' || (value->>'id'),value FROM jsonb_array_elements($1::jsonb)
      ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,updated_at=now() WHERE public_nba_resources.payload IS DISTINCT FROM excluded.payload`,[JSON.stringify(games)]);
  }
}
