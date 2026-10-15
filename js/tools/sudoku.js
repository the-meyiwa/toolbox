import { dayKey, DIFFICULTIES, peers, conflicts, restorePuzzle, validDailyPuzzle } from '../lib/sudoku.js';
import { icon } from '../lib/icons.js';
import { getCurrentUser } from '../lib/supabase.js';

export default {
  render(container) {
    this.destroy();
    const lifetime=new AbortController(),{signal}=lifetime,owner=getCurrentUser()?.id||'guest',key=`toolbox.sudoku.v1:${owner}`;
    let game=null,selected=0,pencil=false,checking=true,paused=false,revision=0,tick=0,midnight=0,lastAt=performance.now(),worker=null,alive=true;
    let records={};try{records=JSON.parse(localStorage.getItem(key)||'{}');if(!records||typeof records!=='object'||Array.isArray(records))records={};}catch{}
    container.innerHTML=`<section class="sudoku"><header class="sdk-head"><div><h2>Sudoku</h2><p data-day>One quiet challenge, every day.</p></div><label class="sdk-difficulty"><span>Difficulty</span><select aria-label="Difficulty"><option value="easy">Easy</option><option value="normal" selected>Normal</option><option value="hard">Hard</option></select></label></header>
      <div class="sdk-new-day" hidden><span>Today’s puzzle is ready.</span><button class="btn btn-secondary" data-action="today">Play today</button></div>
      <div class="sdk-meta"><span data-progress>Preparing today’s puzzle…</span><button data-action="pause" class="sdk-clock" aria-label="Pause puzzle"><span data-time>0:00</span> ${icon('pause')}</button></div>
      <div class="sdk-stage"><div class="sdk-board" role="grid" aria-label="Sudoku board" aria-rowcount="9" aria-colcount="9">${Array.from({length:9},(_,r)=>`<div class="sdk-row" role="row">${Array.from({length:9},(_,c)=>`<button class="sdk-cell" role="gridcell" tabindex="-1" data-cell="${r*9+c}" aria-rowindex="${r+1}" aria-colindex="${c+1}"><span class="sdk-value"></span><span class="sdk-notes" aria-hidden="true">${Array.from({length:9},(_,i)=>`<i>${i+1}</i>`).join('')}</span></button>`).join('')}</div>`).join('')}</div><div class="sdk-pause" hidden><h3>Take your time.</h3><button class="btn btn-primary" data-action="pause">Resume puzzle</button></div></div>
      <div class="sdk-actions"><button class="btn btn-ghost" data-action="undo" aria-label="Undo last move">${icon('undo')}<span>Undo</span></button><button class="btn btn-ghost" data-action="erase">${icon('x')}<span>Erase</span></button><button class="btn btn-ghost" data-action="pencil" aria-pressed="false">${icon('pencil')}<span>Notes</span></button><button class="btn btn-ghost" data-action="check" aria-pressed="true" title="Highlight mistakes as you play">${icon('check')}<span>Check</span></button><button class="btn btn-ghost" data-action="hint">${icon('info')}<span>Hint</span></button></div>
      <div class="sdk-numbers" role="group" aria-label="Enter a number">${Array.from({length:9},(_,i)=>`<button data-number="${i+1}" aria-label="Enter ${i+1}"><strong>${i+1}</strong><small></small></button>`).join('')}</div>
      <p class="sdk-status" role="status" aria-live="polite"></p><footer class="sdk-foot"><p>Fill every row, column and box with 1–9. One solution. A new puzzle each day.</p><button class="btn btn-ghost" data-action="restart">Restart today’s puzzle</button><p class="sdk-keys">Arrow keys move · 1–9 enter · Backspace erases · N toggles notes · Ctrl/⌘ Z undoes</p></footer></section>`;
    const root=container.querySelector('.sudoku'),cells=[...root.querySelectorAll('[data-cell]')],difficulty=root.querySelector('select'),status=root.querySelector('[role=status]');
    const current=()=>alive&&(getCurrentUser()?.id||'guest')===owner;
    const complete=()=>game?.board.every((n,i)=>n===game.solution[i]);
    const storageId=()=>`${game.day}:${game.difficulty}`;
    const accountTime=()=>{const now=performance.now();if(game&&!document.hidden&&!paused&&!complete())game.elapsed+=(now-lastAt)/1000;lastAt=now;};
    const save=()=>{if(!game||!current())return;records[storageId()]={day:game.day,difficulty:game.difficulty,board:game.board,notes:game.notes,elapsed:game.elapsed,hints:game.hints};const keys=Object.keys(records).sort();while(keys.length>21)delete records[keys.shift()];try{localStorage.setItem(key,JSON.stringify(records));}catch{status.textContent='Device storage is full. Keep this page open to retain your progress.';}};
    const paint=()=>{
      if(!game||!current())return;
      const solved=complete(),value=game.board[selected],finished=game.board.filter(Boolean).length;
      cells.forEach((cell,i)=>{
        cell.classList.toggle('is-given',!!game.givens[i]);cell.classList.toggle('is-selected',i===selected);cell.classList.toggle('is-peer',peers(i,selected));cell.classList.toggle('is-same',!!value&&game.board[i]===value);cell.classList.toggle('is-wrong',checking&&!game.givens[i]&&!!game.board[i]&&(conflicts(game.board,i)||game.board[i]!==game.solution[i]));
        cell.tabIndex=i===selected?0:-1;cell.setAttribute('aria-selected',String(i===selected));cell.setAttribute('aria-readonly',String(!!game.givens[i]));
        cell.querySelector('.sdk-value').textContent=game.board[i]||'';
        cell.querySelectorAll('i').forEach((mark,n)=>{mark.style.visibility=!game.board[i]&&(game.notes[i]&(1<<(n+1)))?'visible':'hidden';});
        const notes=Array.from({length:9},(_,n)=>game.notes[i]&(1<<(n+1))?n+1:0).filter(Boolean);
        cell.setAttribute('aria-invalid', String(checking && !game.givens[i] && !!game.board[i] && game.board[i] !== game.solution[i]));
        cell.setAttribute('aria-label',`Row ${Math.floor(i/9)+1}, column ${i%9+1}, ${game.board[i]||'empty'}${game.givens[i]?', given':notes.length?', notes '+notes.join(', '):''}`);
      });
      root.querySelector('[data-progress]').textContent=solved?`Completed · ${game.hints} hint${game.hints===1?'':'s'}`:`${81-finished} cells to go`;
      root.querySelector('[data-day]').textContent=new Date(game.day+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'});
      root.querySelector('[data-time]').textContent=`${Math.floor(game.elapsed/60)}:${String(Math.floor(game.elapsed%60)).padStart(2,'0')}`;
      root.querySelector('[data-action=undo]').disabled=!game.history.length||paused;
      root.querySelector('[data-action=pencil]').setAttribute('aria-pressed',String(pencil));root.querySelector('[data-action=check]').setAttribute('aria-pressed',String(checking));
      root.querySelector('.sdk-pause').hidden=!paused;root.querySelector('.sdk-board').inert=paused;
      root.querySelector('.sdk-board').style.visibility=paused?'hidden':'';
      root.querySelectorAll('[data-number]').forEach(button=>{const n=Number(button.dataset.number),left=9-game.board.filter(value=>value===n).length;button.querySelector('small').textContent=Math.max(0,left);button.disabled=paused||solved;});
      if(solved)status.textContent='Nicely done. Today’s puzzle is complete.';
    };
    const enter=(number,hint=false)=>{
      if(!game||paused||complete()||game.givens[selected])return;
      if(!hint&&!number&&!game.board[selected]&&!game.notes[selected])return;
      accountTime();game.history.push({board:game.board.slice(),notes:game.notes.slice()});if(game.history.length>80)game.history.shift();
      if(pencil&&number&&!hint){if(game.board[selected])game.board[selected]=0;game.notes[selected]^=1<<number;}
      else{game.board[selected]=number;game.notes[selected]=0;if(number)game.notes=game.notes.map((mask,i)=>peers(i,selected)?mask&~(1<<number):mask);}
      if(hint)game.hints++;status.textContent=hint?'A number has been revealed.':checking&&!pencil&&number&&number!==game.solution[selected]?'That number is not correct for this cell. Try another number.':'';save();paint();
    };
    const load=async(day=dayKey(),level=difficulty.value)=>{
      accountTime();save();const id=++revision;worker?.terminate();game=null;paused=false;checking=true;status.textContent='Preparing your daily puzzle…';root.setAttribute('aria-busy','true');root.querySelector('.sdk-board').inert=true;
      try{
        let puzzle; try { const cached=JSON.parse(localStorage.getItem('toolbox.sudoku.puzzles.v1')||'[]'); puzzle=Array.isArray(cached)?cached.find(p=>validDailyPuzzle(p,day,level)):null; } catch {}
        if(!puzzle) puzzle=await new Promise((resolve,reject)=>{worker=new Worker(new URL('../lib/sudoku-worker.js',import.meta.url),{type:'module'});worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.puzzle);worker.onerror=()=>reject(Error('The puzzle could not be prepared. Reload to try again.'));worker.postMessage({id,day,difficulty:level});});
        if(id!==revision||!current())return;worker?.terminate();worker=null;
        try { let cached=JSON.parse(localStorage.getItem('toolbox.sudoku.puzzles.v1')||'[]'); if(!Array.isArray(cached))cached=[]; cached=cached.filter(p=>p?.day===day&&p.difficulty!==level); cached.push(puzzle);localStorage.setItem('toolbox.sudoku.puzzles.v1',JSON.stringify(cached.slice(-3))); } catch {}
        game=restorePuzzle(puzzle,records[`${day}:${level}`]);selected=game.givens.findIndex(n=>!n);if(selected<0)selected=0;lastAt=performance.now();status.textContent='';difficulty.value=level;root.querySelector('.sdk-new-day').hidden=day===dayKey();save();paint();
      }catch(error){if(id===revision){worker?.terminate();worker=null;if(current())status.textContent=error.message;}}
      finally{if(current()&&id===revision)root.removeAttribute('aria-busy');}
    };
    root.addEventListener('click',async event=>{
      const cell=event.target.closest('[data-cell]');if(cell&&game){selected=Number(cell.dataset.cell);paint();return;}
      const number=event.target.closest('[data-number]');if(number){enter(Number(number.dataset.number));return;}
      const action=event.target.closest('[data-action]')?.dataset.action;
      if(action==='today'){await load();return;}
      if(!game)return;
      if(action==='undo'&&game.history.length){const previous=game.history.pop();game.board=previous.board;game.notes=previous.notes;status.textContent='';save();}
      if(action==='erase')enter(0);
      if(action==='pencil')pencil=!pencil;
      if(action==='check'){checking=!checking;status.textContent=checking?(game.board.some((n,i)=>n&&!game.givens[i]&&n!==game.solution[i])?'Highlighted entries need another look.':'No incorrect entries so far.'):'Checking is off.';}
      if(action==='pause'){accountTime();paused=!paused;lastAt=performance.now();save();}
      if(action==='hint'&&!paused&&!complete()){if(game.givens[selected]||game.board[selected]===game.solution[selected])selected=game.board.findIndex((n,i)=>!game.givens[i]&&n!==game.solution[i]);if(selected>=0)enter(game.solution[selected],true);}
      if(action==='restart'){const {tbConfirm}=await import('../lib/dialog.js');const original=game;if(await tbConfirm('Clear your entries and restart this daily puzzle?',{title:'Restart puzzle',confirmText:'Restart'})&&current()&&game===original){accountTime();game=restorePuzzle(game,null);paused=false;status.textContent='';lastAt=performance.now();save();}}
      paint();
    },{signal});
    difficulty.addEventListener('change',()=>void load(dayKey(),difficulty.value),{signal});
    root.addEventListener('keydown',event=>{
      if(!event.target.closest('.sdk-board')||!game||paused)return;
      const moves={ArrowLeft:-1,ArrowRight:1,ArrowUp:-9,ArrowDown:9};
      if(event.key in moves){event.preventDefault();selected=(selected+moves[event.key]+81)%81;paint();cells[selected].focus({preventScroll:true});}
      else if(/^[1-9]$/.test(event.key)){event.preventDefault();enter(Number(event.key));}
      else if(['Backspace','Delete','0'].includes(event.key)){event.preventDefault();enter(0);}
      else if(event.key.toLowerCase()==='n'){event.preventDefault();pencil=!pencil;paint();}
      else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();root.querySelector('[data-action=undo]').click();}
    },{signal});
    const checkDay=()=>{if(game)root.querySelector('.sdk-new-day').hidden=game.day===dayKey();};
    const scheduleMidnight=()=>{clearTimeout(midnight);const now=new Date(),next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);midnight=setTimeout(()=>{checkDay();scheduleMidnight();},Math.max(1000,next-now+50));};
    document.addEventListener('visibilitychange',()=>{accountTime();save();if(document.hidden){clearInterval(tick);tick=0;}else{checkDay();lastAt=performance.now();startClock();}},{signal});
    window.addEventListener('pagehide',()=>{accountTime();save();},{signal});
    const startClock=()=>{if(tick||document.hidden)return;tick=setInterval(()=>{accountTime();if(game&&!paused&&!complete()){root.querySelector('[data-time]').textContent=`${Math.floor(game.elapsed/60)}:${String(Math.floor(game.elapsed%60)).padStart(2,'0')}`;if(Math.floor(game.elapsed)%10===0)save();}},1000);};
    this.cleanup=()=>{accountTime();save();alive=false;revision++;worker?.terminate();worker=null;lifetime.abort();clearInterval(tick);clearTimeout(midnight);game=null;records={};root.remove();};
    window.addEventListener('toolbox:authchange',()=>{if(!current())this.destroy();},{signal});
    void load();startClock();scheduleMidnight();
  },
  destroy(){this.cleanup?.();this.cleanup=null;},
};
