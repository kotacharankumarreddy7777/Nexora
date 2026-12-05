export type Snippet = { prefix: string; body: string[]; description: string };

export const SNIPPETS: Snippet[] = [
  { prefix: 'clg', body: ['console.log(${1:message});'], description: 'Console log' },
  { prefix: 'fn', body: ['function ${1:name}(${2:args}) {', '\t$0', '}'], description: 'Function declaration' },
  { prefix: 'afn', body: ['const ${1:name} = async (${2:args}) => {', '\t$0', '};'], description: 'Async arrow function' },
  { prefix: 'for', body: ['for (const ${1:item} of ${2:items}) {', '\t$0', '}'], description: 'For-of loop' },
  { prefix: 'try', body: ['try {', '\t$0', '} catch (e) {', '\tconsole.error(e);', '}'], description: 'Try/catch' },
  { prefix: 'fetch', body: ['const res = await fetch(${1:url});', 'const data = await res.json();', '$0'], description: 'Fetch JSON' },
  { prefix: 'comp', body: ['export function ${1:Name}() {', '\treturn (', '\t\t<div>$0</div>', '\t);', '}'], description: 'React component' },
  { prefix: 'state', body: ['const [${1:value}, set${2:Value}] = useState(${3:init});'], description: 'useState hook' },
  { prefix: 'cls', body: ['export class ${1:Name} {', '\tconstructor() {', '\t\t$0', '\t}', '}'], description: 'Class' },
  { prefix: 'iferr', body: ['if (${1:condition}) {', '\tthrow new Error(${2:message});', '}'], description: 'Guard throw' },
];
