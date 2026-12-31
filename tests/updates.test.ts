import {it, expect} from 'vitest'
import Fastify from 'fastify'
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {updateRoutes} from '../apps/api/updates.ts'
import {installed} from '../apps/dashboard/release.ts'

it('queues only the reviewed release once and rejects mismatches, arbitrary inputs and stale approvals',async()=>{
 const root=await mkdtemp(join(tmpdir(),'desk-check-'))
 const server=Fastify()
 try{
 await mkdir(join(root,'queue'))
 updateRoutes(server,true,root)
 const url='/v1/agent/updates'
 const post=async(payload:Record<string,string>)=>(await server.inject({method:'POST',url,payload})).statusCode
 const a={op:'install',tag:'v99.0.0',commit:'a'.repeat(40)}
 const state={checked:Date.now(),version:installed,phase:'idle',tag:a.tag,commit:a.commit,notes:'',request:''}
 const save=async(fields:object)=>writeFile(join(root,'state.json'),JSON.stringify({...state,...fields}))
 expect(await post(a)).toBe(503)
 await save({checked:0})
 expect(await post(a)).toBe(409)
 await save({})
 expect(await post({...a,command:'unexpected'})).toBe(400)
 expect(await post({...a,commit:'b'.repeat(40)})).toBe(409)
 expect(await post({...a,tag:'v0.1.0'})).toBe(409)
 expect((await Promise.all([post(a),post(a)])).sort()).toEqual([202,409])
 expect(JSON.parse(await readFile(join(root,'queue','request'),'utf8'))).toMatchObject(a)
 }finally{await server.close();await rm(root,{recursive:true,force:true})}
})