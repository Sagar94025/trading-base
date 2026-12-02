const express=require('express'),Db=require('better-sqlite3'),bc=require('bcryptjs'),jwt=require('jsonwebtoken'),fs=require('fs'),path=require('path');
const SECRET=process.env.JWT_SECRET||'dev-secret-change-me',KEY=process.env.MARKET_API_KEY||'';
const db=new Db(path.join(__dirname,'tradingbase.db'));db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
if(!db.prepare('select count(*) c from lessons').get().c){const L=[
['What is a stock?','A stock is a small ownership share in a company. If the company grows, the price tends to rise.','Buying a stock gives you...',['A loan to the company','Part ownership','Guaranteed profit'],1],
['How profit and loss happen','Profit = (Sell price - Buy price) x Quantity. If you sell lower than you bought, you book a loss. Unrealized P&L is on stocks you still hold.','You buy at 100 and sell at 90. You have a...',['Profit','Loss','Neither'],1],
['Risk management','Never risk more than 1-2% of capital on one trade. Use a Stop Loss to cap losses and a Target to book profits.','A Stop Loss is used to...',['Increase profit','Limit loss','Buy more'],1],
['Market vs Limit orders','Market orders execute at the current price. Limit orders execute only at your price or better.','A Limit order executes...',['At any price','At your price or better','Never'],1]];
const i=db.prepare('insert into lessons(title,body,q,opts,ans) values(?,?,?,?,?)');L.forEach(l=>i.run(l[0],l[1],l[2],JSON.stringify(l[3]),l[4]));}
// ---- market data ----
const BASE={RELIANCE:2900,TCS:3900,HDFCBANK:1650,INFY:1550,ICICIBANK:1100,SBIN:800,ITC:430,LT:3500,BHARTIARTL:1400,AXISBANK:1150,KOTAKBANK:1750,HINDUNILVR:2400,WIPRO:480,MARUTI:12000,TATAMOTORS:950,SUNPHARMA:1700,ADANIENT:2800,ASIANPAINT:2900,TITAN:3400,ZOMATO:230,'NIFTY 50':24500,SENSEX:80500};
const cache={};const mode=()=>KEY?'DELAYED':'DEMO';
function seeded(s){let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))>>>0;return()=>(h=(h*1664525+1013904223)>>>0)/4294967296}
async function quote(sym){const now=Date.now(),c=cache[sym];if(c&&now-c.t<(KEY?60000:3000))return c.q;
 let q;if(KEY){try{const r=await(await fetch(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(sym)}&exchange=NSE&apikey=${KEY}`)).json();
  if(r.close)q={symbol:sym,price:+r.close,prev:+r.previous_close,open:+r.open,high:+r.high,low:+r.low,volume:+r.volume||0,status:'DELAYED'}}catch(e){}}
 if(!q){const b=BASE[sym]||1000,r=seeded(sym+Math.floor(now/3e5)),p=+(b*(1+(Math.sin(now/6e5+b)*.01)+(Math.random()-.5)*.002)).toFixed(2);
  q={symbol:sym,price:p,prev:b,open:+(b*1.002).toFixed(2),high:+(p*1.008).toFixed(2),low:+(p*.992).toFixed(2),volume:Math.floor(r()*5e6),status:'DEMO'}}
 q.change=+(q.price-q.prev).toFixed(2);q.pct=+(q.change/q.prev*100).toFixed(2);cache[sym]={t:now,q};return q}
function candles(sym){const b=BASE[sym]||1000,r=seeded(sym);let p=b*.9,o=[];for(let i=0;i<40;i++){const op=p,cl=p*(1+(r()-.47)*.03);o.push({o:op,h:Math.max(op,cl)*1.01,l:Math.min(op,cl)*.99,c:cl});p=cl}return o}
// ---- trading engine ----
async function process(uid){const u=db.prepare('select * from users where id=?').get(uid);
 for(const o of db.prepare("select * from orders where user_id=? and status='PENDING'").all(uid)){const q=await quote(o.symbol);if(o.side==='BUY'?q.price<=o.price:q.price>=o.price)fill(uid,o.id,o.symbol,o.side,o.qty,q.price,o.product)}
 for(const h of db.prepare('select * from holdings where user_id=?').all(uid)){const q=await quote(h.symbol);
  if((h.sl&&q.price<=h.sl)||(h.target&&q.price>=h.target)){db.prepare("insert into orders(user_id,symbol,side,type,qty,price,product,status) values(?,?,?,?,?,?,?,'PENDING')").run(uid,h.symbol,'SELL','AUTO',h.qty,q.price,h.product);
   const id=db.prepare('select max(id) m from orders').get().m;fill(uid,id,h.symbol,'SELL',h.qty,q.price,h.product)}}
 db.prepare("select * from alerts where user_id=? and fired=0").all(uid).forEach(async a=>{const q=await quote(a.symbol);if(a.dir==='above'?q.price>=a.price:q.price<=a.price)db.prepare('update alerts set fired=1 where id=?').run(a.id)})}
function fill(uid,oid,sym,side,qty,price,product){const t=db.transaction(()=>{let pnl=0;
 if(side==='BUY'){db.prepare('update users set cash=cash-? where id=?').run(qty*price,uid);const h=db.prepare('select * from holdings where user_id=? and symbol=?').get(uid,sym);
  if(h)db.prepare('update holdings set qty=qty+?,avg=(avg*qty+?*?)/(qty+?) where user_id=? and symbol=?').run(qty,qty,price,qty,uid,sym);else db.prepare('insert into holdings values(?,?,?,?,null,null,?)').run(uid,sym,qty,price,product)}
 else{const h=db.prepare('select * from holdings where user_id=? and symbol=?').get(uid,sym);pnl=(price-h.avg)*qty;db.prepare('update users set cash=cash+?,realized=realized+? where id=?').run(qty*price,pnl,uid);
  if(h.qty===qty)db.prepare('delete from holdings where user_id=? and symbol=?').run(uid,sym);else db.prepare('update holdings set qty=qty-? where user_id=? and symbol=?').run(qty,uid,sym)}
 db.prepare("update orders set status='EXECUTED',price=?,pnl=? where id=?").run(price,pnl,oid)});t()}
// ---- api ----
const app=express();app.use(express.json());app.use(express.static(path.join(__dirname,'public')));
const A=(req,res,next)=>{try{req.uid=jwt.verify((req.headers.authorization||'').slice(7),SECRET).id;next()}catch(e){res.status(401).json({error:'Please login'})}};
const W=f=>(req,res)=>Promise.resolve(f(req,res)).catch(e=>res.status(400).json({error:e.message}));
const tok=u=>({token:jwt.sign({id:u.id},SECRET,{expiresIn:'7d'}),name:u.name,admin:u.admin});
app.post('/api/signup',W((q,s)=>{const{name,email,password}=q.body;if(!name||!email||!password||password.length<6)throw Error('Name, email and 6+ char password required');
 const first=!db.prepare('select 1 from users').get();try{var r=db.prepare('insert into users(name,email,hash,admin) values(?,?,?,?)').run(name,email.toLowerCase(),bc.hashSync(password,10),first?1:0)}catch(e){throw Error('Email already registered')}
 s.json(tok({id:r.lastInsertRowid,name,admin:first?1:0}))}));
app.post('/api/login',W((q,s)=>{const u=db.prepare('select * from users where email=?').get((q.body.email||'').toLowerCase());if(!u||!bc.compareSync(q.body.password||'',u.hash))throw Error('Invalid credentials');s.json(tok(u))}));
app.get('/api/market',A,W(async(q,s)=>{const qs=await Promise.all(Object.keys(BASE).map(quote));const st=qs.filter(x=>!x.symbol.match(/NIFTY|SENSEX/));
 const d=new Date(Date.now()+19800000),m=d.getUTCHours()*60+d.getUTCMinutes(),open=d.getUTCDay()%6&&m>=555&&m<=930;
 s.json({mode:mode(),marketOpen:!!open,indices:qs.filter(x=>x.symbol.match(/NIFTY|SENSEX/)),stocks:st,gainers:[...st].sort((a,b)=>b.pct-a.pct).slice(0,3),losers:[...st].sort((a,b)=>a.pct-b.pct).slice(0,3)})}));
app.get('/api/quote/:s',A,W(async(q,s)=>s.json({...await quote(q.params.s.toUpperCase()),candles:candles(q.params.s.toUpperCase()),depth:null})));
app.get('/api/search',A,W((q,s)=>s.json(Object.keys(BASE).filter(k=>k.includes((q.query.q||'').toUpperCase()))))); 
app.post('/api/order',A,W(async(q,s)=>{const{side,type,product}=q.body,sym=(q.body.symbol||'').toUpperCase(),qty=parseInt(q.body.qty);if(!BASE[sym]||!(qty>0))throw Error('Invalid order');
 const u=db.prepare('select * from users where id=?').get(q.uid),px=await quote(sym),lim=type==='LIMIT'?+q.body.limit:px.price;if(!(lim>0))throw Error('Invalid price');
 const h=db.prepare('select * from holdings where user_id=? and symbol=?').get(q.uid,sym);
 if(side==='BUY'&&qty*lim>u.cash)throw Error('Insufficient virtual balance');if(side==='SELL'&&(!h||h.qty<qty))throw Error('Not enough shares to sell');
 const id=db.prepare("insert into orders(user_id,symbol,side,type,qty,price,product,status) values(?,?,?,?,?,?,?,'PENDING')").run(q.uid,sym,side,type,qty,lim,product||'DELIVERY').lastInsertRowid;
 if(type==='MARKET'||(side==='BUY'?px.price<=lim:px.price>=lim))fill(q.uid,id,sym,side,qty,px.price,product||'DELIVERY');
 if(side==='BUY'&&(q.body.sl||q.body.target))db.prepare('update holdings set sl=?,target=? where user_id=? and symbol=?').run(+q.body.sl||null,+q.body.target||null,q.uid,sym);
 s.json({ok:true,status:db.prepare('select status from orders where id=?').get(id).status})}));
app.post('/api/cancel/:id',A,W((q,s)=>{db.prepare("update orders set status='CANCELLED' where id=? and user_id=? and status='PENDING'").run(q.params.id,q.uid);s.json({ok:1})}));
app.get('/api/portfolio',A,W(async(q,s)=>{await process(q.uid);const u=db.prepare('select cash,realized,name from users where id=?').get(q.uid);
 const hs=await Promise.all(db.prepare('select * from holdings where user_id=?').all(q.uid).map(async h=>{const p=await quote(h.symbol);return{...h,ltp:p.price,value:p.price*h.qty,pnl:(p.price-h.avg)*h.qty,day:p.change*h.qty}}));
 const inv=hs.reduce((a,h)=>a+h.avg*h.qty,0),val=hs.reduce((a,h)=>a+h.value,0);
 s.json({...u,holdings:hs,invested:inv,value:val,unrealized:val-inv,day:hs.reduce((a,h)=>a+h.day,0),total:u.cash+val-100000,orders:db.prepare('select * from orders where user_id=? order by id desc limit 100').all(q.uid),mode:mode()})}));
app.get('/api/watch',A,W(async(q,s)=>{const r=db.prepare('select * from watch where user_id=?').all(q.uid);s.json(await Promise.all(r.map(async w=>({...w,...await quote(w.symbol)}))))}));
app.post('/api/watch',A,W((q,s)=>{const l=q.body.list||'Default',y=(q.body.symbol||'').toUpperCase();if(!BASE[y])throw Error('Unknown symbol');
 q.body.remove?db.prepare('delete from watch where user_id=? and list=? and symbol=?').run(q.uid,l,y):db.prepare('insert or ignore into watch values(?,?,?)').run(q.uid,l,y);s.json({ok:1})}));
app.get('/api/alerts',A,W((q,s)=>s.json(db.prepare('select * from alerts where user_id=?').all(q.uid))));
app.post('/api/alerts',A,W((q,s)=>{db.prepare('insert into alerts(user_id,symbol,dir,price) values(?,?,?,?)').run(q.uid,q.body.symbol.toUpperCase(),q.body.dir,+q.body.price);s.json({ok:1})}));
app.get('/api/lessons',A,W((q,s)=>s.json(db.prepare('select * from lessons').all())));
app.post('/api/quiz',A,W((q,s)=>{const l=db.prepare('select ans from lessons where id=?').get(q.body.id),ok=l&&l.ans===q.body.choice;if(ok)db.prepare('update users set score=score+10 where id=?').run(q.uid);s.json({correct:!!ok})}));
app.get('/api/leaderboard',A,W(async(q,s)=>{const out=[];for(const u of db.prepare('select id,name,cash,score from users').all()){let v=u.cash;for(const h of db.prepare('select * from holdings where user_id=?').all(u.id))v+=h.qty*(await quote(h.symbol)).price;out.push({name:u.name,ret:+((v-100000)/1000).toFixed(2),score:u.score})}s.json(out.sort((a,b)=>b.ret-a.ret).slice(0,20))}));
const AD=(q,s,n)=>db.prepare('select admin from users where id=?').get(q.uid).admin?n():s.status(403).json({error:'Admin only'});
app.get('/api/admin/users',A,(q,s)=>AD(q,s,()=>s.json(db.prepare('select id,name,email,cash,admin,created from users').all())));
app.post('/api/admin/lesson',A,(q,s)=>AD(q,s,()=>{const b=q.body;db.prepare('insert into lessons(title,body,q,opts,ans) values(?,?,?,?,?)').run(b.title,b.body,b.q,JSON.stringify(b.opts),b.ans);s.json({ok:1})}));
app.delete('/api/admin/user/:id',A,(q,s)=>AD(q,s,()=>{['users','holdings','orders','watch','alerts'].forEach(t=>db.prepare(`delete from ${t} where ${t==='users'?'id':'user_id'}=?`).run(q.params.id));s.json({ok:1})}));
app.listen(process.env.PORT||3000,()=>console.log('Trading Base running | mode:',mode()));
