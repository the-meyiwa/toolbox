import {TEMPLATES,TEMPLATE_ORDER} from '../playground/templates.js';
import {LANGS,languageOf} from '../playground/languages.js';
import {REMOTE} from '../playground/wandbox.js';
const BASE=new Set(['web','python','cpp','java']);
const PROGRAMS={
 javascript:'const total = VALUE;\nconsole.log(total);\n',typescript:'const total: number = VALUE;\nconsole.log(total);\n',
 php:'<?php\n$total = VALUE;\necho $total . "\\n";\n',python:'total = VALUE\nprint(total)\n',
 c:'#include <stdio.h>\nint main(void) { int total = VALUE; printf("%d\\n", total); return 0; }\n',
 cpp:'#include <iostream>\nint main() { int total = VALUE; std::cout << total << "\\n"; }\n',
 java:'public class Main { public static void main(String[] args) { int total = VALUE; System.out.println(total); } }\n',
 lua:'local total = VALUE\nprint(total)\n',sql:'SELECT VALUE AS total;\n',
 go:'package main\nimport "fmt"\nfunc main() { total := VALUE; fmt.Println(total) }\n',
 rust:'fn main() { let total = VALUE; println!("{}", total); }\n',
 csharp:'using System; class Program { static void Main() { int total = VALUE; Console.WriteLine(total); } }\n',
 ruby:'total = VALUE\nputs total\n',swift:'let total = VALUE\nprint(total)\n',
 scala:'object Main extends App { val total = VALUE; println(total) }\n',haskell:'main = print (VALUE)\n',
 perl:'my $total = VALUE;\nprint "$total\\n";\n',bash:'total=$((VALUE))\necho "$total"\n',
 r:'total <- VALUE\ncat(total, "\\n")\n',ocaml:'let () = Printf.printf "%d\\n" (VALUE)\n',
 elixir:'total = VALUE\nIO.puts(total)\n',pascal:'program Total; var total: integer; begin total := VALUE; writeln(total); end.\n',
 zig:'const std = @import("std");\npub fn main() void { const total: i32 = VALUE; std.debug.print("{d}\\n", .{total}); }\n',
};
const WEB=new Set(['vite-react','vite-react-ts','vite-vue','vite-vanilla','game']);
function program(key,lang){
 if(key==='vite-react'||key==='vite-react-ts')return 'export default function App() { const total = VALUE; return <main><h1>Your first component</h1><output>{total}</output></main>; }\n';
 if(key==='vite-vue')return 'export default { setup() { const total = VALUE; return { total }; }, template: \u0060<main><h1>Your first component</h1><output>{{ total }}</output></main>\u0060 };\n';
 if(key==='vite-vanilla')return 'const total = VALUE;\ndocument.querySelector("#app").innerHTML = \u0060<main><h1>Your first module</h1><output>\u0024{total}</output></main>\u0060;\n';
 if(key==='game')return 'const canvas = document.querySelector("canvas");\nconst context = canvas.getContext("2d");\nconst total = VALUE;\ncontext.fillText(String(total), 20, 30);\nconsole.log(total);\n';
 if(key==='express')return 'const express = require("express");\nconst app = express();\nconst total = VALUE;\napp.get("/total", (req, res) => res.json({ total }));\n// Check the value before starting a persistent HTTP server.\nconsole.log(total);\n';
 if(key==='python-data')return 'import pandas as pd\nrows = pd.DataFrame({"amount": [21, 34]})\ntotal = VALUE\nprint(total)\n';
 return PROGRAMS[lang]||PROGRAMS.javascript;
}
const intro={
 'vite-react':'React renders JSX from a component function. Braces put a JavaScript value into the page. Keep the default export so the entry module can import it.',
 'vite-react-ts':'A React component can use TypeScript for its data and JSX for its view. Keep the default export and use an expression inside the output element.',
 'vite-vue':'Vue exposes setup values to its template. Double braces display total; the setup function returns that value to the template.',
 'vite-vanilla':'Vite serves ES modules. This entry module updates the app element with a template literal; the preview runs the real module.',
 express:'An Express route receives a request and a response. The total variable becomes JSON at /total. This first exercise checks its computation without leaving a server running.',
 'node-cli':'Node scripts run in a worker with a virtual file system. console.log writes a value to the terminal. This exercise needs no interactive input.',
 'python-data':'A pandas DataFrame holds rows and columns. Select the amount column and sum it: rows["amount"].sum(). Work on the values, rather than printing an answer directly.',
 php:'PHP variables begin with a dollar sign. echo prints a value; a dot concatenates text. PHP runs on your device in the same bounded WebAssembly runtime as Playground.',
 sql:'SELECT evaluates an expression and returns a result row. AS names the result column. This is real SQLite running on your device.',
 game:'A canvas is an immediate drawing surface. fillText draws your computed score. console.log also exposes the score for the lesson checks.',
 'cpp-project':'C++ projects can contain multiple source and header files. Start with a small entry program; the supporting project files remain available in the workspace.',
};
function course(key,template=null,language=null){
 const t=template?TEMPLATES[template]:null;
 const file=template==='blank'?'index.js':t?.open||REMOTE[language]?.main||'index.js';
 const lang=language||languageOf(file);
 const ml=template?.startsWith('ml-');
 const full=t?.files()||{};
 const source=ml?full[file]:program(template,lang);
 const steps=ml?[
  {title:'Prevent data leakage',text:'Fit the scaler using training data. The held-out test data must use the same fitted scaler through transform. Fix the line that currently fits on the test data. Check runs the full local pipeline and verifies that it exports a result.',seed:source.replace('X_test = scaler.transform(X_test)','X_test = scaler.fit_transform(X_test)'),solution:source,hint:'X_test = scaler.transform(X_test)',tests:[['Use the training scaler for the test data',{src:'X_test\\s*=\\s*scaler\\.transform\\(X_test\\)'}],['Export the measured model result',{out:'Saved results/model.json'}]]},
  {title:'Bound a training experiment',text:'Set epochs to 10. Keep the split, training, evaluation and export stages. Follow real training progress in the output panel; this is a small experiment on your device.',seed:source,solution:source.replace(/epochs = \d+/,'epochs = 10'),hint:'epochs = 10',tests:[['Use ten training epochs',{src:'epochs\\s*=\\s*10\\b'}],['Complete evaluation and export',{out:'Saved results/model.json'}]]}
 ]:[55,100].map((goal,i)=>{
  const expression=template==='python-data'&&i===0?'rows["amount"].sum()':i===0?'21 + 34':'50 + 50';
  const solution=source.replace('VALUE',expression);
  return {title:i?'Change the computed result':'Compute and display a value',text:(intro[template]||('Use '+(LANGS[lang]?.name||lang)+' to compute a value and display the result.'))+'\n\n'+(i?'Change the computation so it displays 100.':'Replace the initial zero with '+expression+' so it displays 55.')+'\n\nThe supporting files are loaded from the '+(t?.name||LANGS[lang]?.name||lang)+' workspace. Check runs the program or its live browser preview. A result must come from a valid, running program.',seed:source.replace('VALUE',i?'21 + 34':'0'),solution,hint:expression,tests:[['Compute '+goal+' rather than printing a literal answer',{src:template==='python-data'&&i===0?'rows\\[.*amount.*\\]\\.sum\\(\\)':i?'50\\s*\\+\\s*50':'21\\s*\\+\\s*34'}],['Display '+goal+' in the running result',{out:'(?:^|\\s|[│|])'+goal+'(?:$|\\s|[│|])'}]]};
 });
 return {id:'stack-'+key,title:(t?.name||LANGS[lang]?.name||key)+' Foundations',short:t?.name||LANGS[lang]?.name||key,blurb:t?.description||'Run, edit and check a small '+LANGS[lang]?.name+' program with the Playground engine.',lang:WEB.has(template)?'stack-web':lang,file,template,workspace:true,remote:Boolean(LANGS[lang]?.runner==='remote'||lang==='c'||lang==='cpp'),files:full,sections:[{id:'foundation',title:ml?'A reliable learning pipeline':'First working project',blurb:ml?'Split, train, evaluate and export.':'Read the entry file, compute a value and see the result.',steps}]};
}
export const WORKSPACE_COURSES=[...TEMPLATE_ORDER.filter(k=>!BASE.has(k)).map(k=>course(k,k)),...Object.values(LANGS).filter(l=>l.runner==='remote'&&!['java','swift'].includes(l.id)).map(l=>course(l.id,null,l.id))];
