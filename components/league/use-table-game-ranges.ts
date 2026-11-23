"use client";
import { useEffect, useState, type RefObject } from "react";
import { CATEGORIES } from "@/lib/schema";
import { gameRange } from "@/lib/player-distribution";
import type { PlayerGames } from "@/lib/player-games";

type Result = { ranges?: Partial<Record<typeof CATEGORIES[number], ReturnType<typeof gameRange>>>; stale?: boolean; error?: boolean };
const cache = new Map<string, { value: Result; expires: number }>();

/** Fetch only on-screen rows, with at most three requests and no requests while disabled. */
export function useTableGameRanges(root: RefObject<HTMLDivElement|null>, enabled: boolean, season: number|undefined, rowIds: string) {
  const [results,setResults] = useState<Record<number,Result>>({});
  useEffect(()=>{
    setResults({});
    if (!enabled || !season || !root.current) return;
    const controller = new AbortController(), visible = new Set<number>(), attempted = new Set<number>();
    let running = 0;
    const publish = (id:number,value:Result)=>{if(!controller.signal.aborted)setResults(previous=>({...previous,[id]:value}));};
    const pump = ()=>{
      if(controller.signal.aborted)return;
      for(const id of visible) {
        if(attempted.has(id))continue;
        const key = `${season}:${id}`, saved=cache.get(key);
        if(saved && saved.expires>Date.now()){attempted.add(id);publish(id,saved.value);continue;}
        if(running>=3)break;
        attempted.add(id);running++;
        void (async()=>{
          try {
            const response=await fetch(`/api/players/${id}/games?season=${season}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
            if(!response.ok)throw Error("Unavailable");
            const log=await response.json() as PlayerGames;
            const value:Result={ranges:Object.fromEntries(CATEGORIES.map(c=>[c,gameRange(log.games,c)])),stale:log.stale};
            if(controller.signal.aborted)return;
            if(cache.size>=500)cache.delete(cache.keys().next().value!);
            cache.set(key,{value,expires:Date.now()+(log.stale?20000:300000)});
            publish(id,value);
          } catch { publish(id,{error:true}); }
          finally { running--;pump(); }
        })();
      }
    };
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){const id=Number((entry.target as HTMLElement).dataset.rangePlayer);if(entry.isIntersecting)visible.add(id);else visible.delete(id);}
      pump();
    },{rootMargin:"100px 0px"});
    root.current.querySelectorAll("[data-range-player]").forEach(row=>observer.observe(row));
    return()=>{observer.disconnect();controller.abort();};
  },[root,enabled,season,rowIds]);
  return results;
}
