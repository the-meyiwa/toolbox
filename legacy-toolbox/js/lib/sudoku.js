// Daily puzzles are deterministic, generated locally, and checked for one solution.
export const DIFFICULTIES = Object.freeze({ easy: 40, normal: 33, hard: 27 });
export function dayKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
export const peers = (a,b) => a !== b && (Math.floor(a/9) === Math.floor(b/9) || a%9 === b%9 || Math.floor(a/27) === Math.floor(b/27) && Math.floor(a%9/3) === Math.floor(b%9/3));
export function conflicts(board,index) { return !!board[index] && board.some((value,other) => value === board[index] && peers(index,other)); }
function randomFor(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0),16777619);
  return () => { state += 0x6d2b79f5; let x=state; x=Math.imul(x ^ x>>>15,x|1);x^=x+Math.imul(x ^ x>>>7,x|61);return ((x ^ x>>>14)>>>0)/4294967296; };
}
const shuffle = (items,random) => { const out=[...items];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out; };
export function solutionCount(source, limit = 2) {
  if (!Array.isArray(source) || source.length!==81 || source.some(n=>!Number.isInteger(n)||n<0||n>9)) return 0;
  const board=source.slice(),rows=new Uint16Array(9),cols=new Uint16Array(9),boxes=new Uint16Array(9);
  const box = i => Math.floor(i/27)*3+Math.floor(i%9/3);
  for(let i=0;i<81;i++) if(board[i]) { const bit=1<<board[i],r=Math.floor(i/9),c=i%9,b=box(i);if((rows[r]|cols[c]|boxes[b])&bit)return 0;rows[r]|=bit;cols[c]|=bit;boxes[b]|=bit; }
  let found=0;
  function visit() {
    if(found>=limit)return;
    let target=-1,mask=0,best=10;
    for(let i=0;i<81;i++) if(!board[i]) {
      const choices=1022&~(rows[Math.floor(i/9)]|cols[i%9]|boxes[box(i)]);
      let bits=choices,count=0;while(bits){bits&=bits-1;count++;}
      if(!count)return;if(count<best){target=i;mask=choices;best=count;if(best===1)break;}
    }
    if(target<0){found++;return;}
    const r=Math.floor(target/9),c=target%9,b=box(target);
    for(let n=1;n<=9;n++)if(mask&(1<<n)){const bit=1<<n;board[target]=n;rows[r]|=bit;cols[c]|=bit;boxes[b]|=bit;visit();rows[r]^=bit;cols[c]^=bit;boxes[b]^=bit;if(found>=limit)break;}
    board[target]=0;
  }
  visit();return found;
}
export function dailyPuzzle(day = dayKey(), difficulty = 'normal') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(Object.hasOwn(DIFFICULTIES, difficulty))) throw new Error('Choose a valid date and difficulty.');
  const random=randomFor(`toolbox-sudoku-v1:${day}:${difficulty}`),groups=[0,1,2];
  const order=()=>shuffle(groups,random).flatMap(b=>shuffle(groups,random).map(r=>b*3+r));
  const rows=order(),cols=order(),digits=shuffle([1,2,3,4,5,6,7,8,9],random),transpose=random()>.5;
  const solution=rows.flatMap(r=>cols.map(c=>digits[((transpose?c:r)*3+Math.floor((transpose?c:r)/3)+(transpose?r:c))%9]));
  const givens=solution.slice(); let remaining=81;
  for(const index of shuffle(Array.from({length:81},(_,i)=>i),random)) {
    if(remaining<=DIFFICULTIES[difficulty])break;
    const value=givens[index];givens[index]=0;
    if(solutionCount(givens)===1)remaining--;else givens[index]=value;
  }
  return { version:1, day, difficulty, givens, solution };
}
export function restorePuzzle(puzzle, saved) {
  const fresh={...puzzle,board:puzzle.givens.slice(),notes:Array(81).fill(0),elapsed:0,hints:0,history:[]};
  if(!saved || saved.day!==puzzle.day || saved.difficulty!==puzzle.difficulty || !Array.isArray(saved.board) || saved.board.length!==81 || saved.board.some((n,i)=>!Number.isInteger(n)||n<0||n>9||puzzle.givens[i]&&n!==puzzle.givens[i]))return fresh;
  const notes=Array.isArray(saved.notes)&&saved.notes.length===81?saved.notes.map((n,i)=>saved.board[i]?0:(Number(n)||0)&1022):fresh.notes;
  return {...fresh,board:saved.board.slice(),notes,elapsed:Math.max(0,Math.min(31_536_000,Number(saved.elapsed)||0)),hints:Math.max(0,Math.min(81,Number(saved.hints)||0))};
}

/** Validate a cached daily board without rerunning generation on tool reopen. */
export function validDailyPuzzle(puzzle,day,difficulty) {
 if(!puzzle || puzzle.version!==1 || puzzle.day!==day || puzzle.difficulty!==difficulty || !Object.hasOwn(DIFFICULTIES,difficulty))return false;
 if(!Array.isArray(puzzle.solution)||puzzle.solution.length!==81||puzzle.solution.some(n=>!Number.isInteger(n)||n<1||n>9)||solutionCount(puzzle.solution)!==1)return false;
 if(!Array.isArray(puzzle.givens)||puzzle.givens.length!==81||puzzle.givens.some((n,i)=>!Number.isInteger(n)||n<0||n>9||n&&n!==puzzle.solution[i]))return false;
 return puzzle.givens.filter(Boolean).length>=DIFFICULTIES[difficulty]&&solutionCount(puzzle.givens)===1;
}
