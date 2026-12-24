import { dailyPuzzle } from './sudoku.js';
self.onmessage = ({data}) => { try { self.postMessage({id:data.id,puzzle:dailyPuzzle(data.day,data.difficulty)}); } catch { self.postMessage({id:data.id,error:'The puzzle could not be prepared.'}); } };
