import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyPuzzle, dayKey, solutionCount, conflicts, restorePuzzle, validDailyPuzzle } from '../../js/lib/sudoku.js';
test('Daily Sudoku is stable for the local day and changes on the next day',()=>{
  assert.equal(dayKey(new Date(2026,9,14,0,1)),'2026-10-14');
  const a=dailyPuzzle('2026-10-14');assert.deepEqual(a,dailyPuzzle('2026-10-14'));assert.notDeepEqual(a.givens,dailyPuzzle('2026-10-15').givens);
});
test('Every difficulty gives a valid completed grid and exactly one solution across daily seeds',()=>{
  for(const difficulty of ['easy','normal','hard'])for(let day=1;day<=12;day++){
    const puzzle=dailyPuzzle(`2026-10-${String(day).padStart(2,'0')}`,difficulty);
    assert.equal(solutionCount(puzzle.solution),1);assert.ok(puzzle.solution.every((_,i)=>!conflicts(puzzle.solution,i)));
    assert.equal(solutionCount(puzzle.givens),1);assert.ok(puzzle.givens.every((n,i)=>!n||n===puzzle.solution[i]));
    assert.ok(puzzle.givens.filter(Boolean).length<=(difficulty==='easy'?40:difficulty==='normal'?36:32));
  }
});
test('Saved games preserve mistakes/notes but cannot change a given or leak another day',()=>{
  const puzzle=dailyPuzzle('2026-10-14'),fresh=restorePuzzle(puzzle),i=puzzle.givens.findIndex(n=>!n),j=puzzle.givens.findIndex(Boolean);
  fresh.board[i]=puzzle.solution[i]%9+1;fresh.notes[i]=1022;fresh.elapsed=125;fresh.hints=1;
  const restored=restorePuzzle(puzzle,fresh);assert.equal(restored.board[i],fresh.board[i]);assert.equal(restored.notes[i],0);assert.equal(restored.elapsed,125);
  const changed={...fresh,board:fresh.board.slice()};changed.board[j]=0;assert.deepEqual(restorePuzzle(puzzle,changed).board,puzzle.givens);
  assert.deepEqual(restorePuzzle(puzzle,{...fresh,day:'2026-10-13'}).board,puzzle.givens);
});

test('cached daily boards are verified before restoring without worker startup',()=>{const p=dailyPuzzle('2026-10-15');assert.equal(validDailyPuzzle(p,p.day,p.difficulty),true);assert.equal(validDailyPuzzle(p,'2026-10-16',p.difficulty),false);assert.equal(validDailyPuzzle({...p,solution:Array(81).fill(1)},p.day,p.difficulty),false);assert.equal(validDailyPuzzle({...p,givens:Array(81).fill(0)},p.day,p.difficulty),false);});
