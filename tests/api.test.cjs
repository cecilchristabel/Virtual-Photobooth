const test = require('node:test');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'snap-api-'));
async function start() {
 const child = spawn(process.execPath,['server/index.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,HOST:'127.0.0.1',PORT:'0',DATA_DIR:dir,DATA_FILE:path.join(dir,'sessions.json')}});
 const base=await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{const m=d.toString().match(/http:\/\/127\.0\.0\.1:\d+/);if(m) resolve(m[0]);});child.on('error',reject);child.on('exit',code=>reject(Error('Server exited '+code)));});
 return {child,base};
}
const stop = child => new Promise(resolve=>{child.once('exit',resolve);child.kill();});
test('shared POST, independent GET, PNG, validation and restart persistence',async()=>{
 let {child,base}=await start();
 try {
  const body=await sharp({create:{width:50,height:50,channels:4,background:'#ff6699'}}).png().toBuffer();
  const headers={'Content-Type':'image/png','X-Share-Consent':'yes'};
  assert.deepEqual((await (await fetch(base+'/api/stickers')).json()).stickers,[]);
  assert.equal((await fetch(base+'/')).status,200);
  assert.equal((await fetch(base+'/api/health')).status,200);
  const session=await fetch(base+'/api/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({photoCount:3,filters:['Normal','B&W','Sepia']})});
  assert.equal(session.status,201);
  assert.equal((await (await fetch(base+'/api/analytics/summary')).json()).totalPhotos,3);
  assert.equal((await fetch(base+'/api/analytics/daily')).status,200);
  assert.equal((await fetch(base+'/api/analytics/filters')).status,200);
  assert.equal((await fetch(base+'/api/stickers',{method:'POST',headers:{'Content-Type':'image/png'},body})).status,400);
  assert.equal((await fetch(base+'/api/stickers',{method:'POST',headers,body:Buffer.from('invalid')})).status,400);
  assert.equal((await fetch(base+'/api/stickers',{method:'POST',headers,body:Buffer.alloc(2*1024*1024+1)})).status,413);
  const post=await fetch(base+'/api/stickers?name=Flower',{method:'POST',headers,body});
  assert.equal(post.status,201);const {sticker}=await post.json();
  const second=await (await fetch(base+'/api/stickers')).json();assert.equal(second.stickers[0].id,sticker.id);
  const img=await fetch(base+sticker.imageUrl);assert.equal(img.headers.get('content-type'),'image/png');assert.equal((await sharp(Buffer.from(await img.arrayBuffer())).metadata()).width,50);
  assert.equal((await fetch(base+'/api/stickers?name=Duplicate',{method:'POST',headers,body})).status,200);
  assert.equal((await fetch(base+'/data/stickers.sqlite')).status,404);
  await stop(child);child=null;
  ({child,base}=await start());
  assert.equal((await (await fetch(base+'/api/stickers')).json()).stickers[0].id,sticker.id);
 }finally{if(child)await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});
