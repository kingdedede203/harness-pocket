// Apply the companion's presentation patch in a disposable build checkout.
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'

const folder=resolve(process.argv[2]||'upstream')
const head=execFileSync('git',['-C',folder,'rev-parse','HEAD'],{encoding:'utf8'}).trim()
if(head!=='60302c52a81f55b264c996d10a921969cb388fa5')throw Error('Unexpected desktop source revision.')

function replace(source,fragment,replacement){
  if(source.split(fragment).length!==2)throw Error('Pinned desktop source changed. Update the companion build patch.')
  return source.replace(fragment,replacement)
}

const chatPath=join(folder,'components/chat.tsx')
const findPath=join(folder,'components/session-find.tsx')
let chat=readFileSync(chatPath,'utf8').replace(/\r\n/g,'\n')
let find=readFileSync(findPath,'utf8').replace(/\r\n/g,'\n')
const graphPath=join(folder,'components/graph-view.tsx')
const graph=readFileSync(graphPath,'utf8').replace(/\r\n/g,'\n')
const refresh='useServerEvent("sources-changed", () => setRefreshTick(tick => tick + 1));'
if(!graph.includes(refresh)){
  const next=replace(graph,'useServerResync(() => readPipelineStatus());',
    'useServerResync(() => readPipelineStatus());\n\t'+refresh)
  writeFileSync(graphPath,next)
}
if(chat.includes('data-testid="desktop-load-earlier"')){
  if(!find.includes('onOpenHistory?.();'))throw Error('Desktop presentation patch was only partially applied.')
  process.exit(0)
}

chat=replace(chat,'import { createPortal } from "react-dom";',
  'import { createPortal, flushSync } from "react-dom";\nimport { messageIdFromHash } from "@/src/core";')

const rows='const { rows: transcriptRows, reportDemoOpen } = useDemoTranscriptRows(messages, replayDemoIds, surfaceTarget);'
chat=replace(chat,rows,rows+`
  // Limit the initial Markdown render. The session model, exports and model
  // context still receive the complete conversation. New turns never push
  // rows the reader has already loaded out of the visible transcript.
  const [earlierRows, setEarlierRows] = useState(() => {
    const minimum = 4;
    const maximum = 24;
    const characterBudget = 16000;
    let start = transcriptRows.length;
    let characters = 0;
    while (start > 0 && transcriptRows.length - start < maximum) {
      const next = transcriptRows[start - 1]!;
      const size = JSON.stringify(next.message.parts).length;
      if (transcriptRows.length - start >= minimum && characters + size > characterBudget) break;
      characters += size;
      start--;
    }
    return start;
  });
  const hiddenRows = replayDemoIds.length ? 0 : Math.min(earlierRows, Math.max(0, transcriptRows.length - 4));
  const showFullHistory = useCallback(() => setEarlierRows(0), []);
  useEffect(() => {
    const openMessageAnchor = () => {
      if (messageIdFromHash(window.location.hash)) showFullHistory();
    };
    openMessageAnchor();
    window.addEventListener("hashchange", openMessageAnchor);
    window.addEventListener("popstate", openMessageAnchor);
    return () => {
      window.removeEventListener("hashchange", openMessageAnchor);
      window.removeEventListener("popstate", openMessageAnchor);
    };
  }, [showFullHistory]);
  useEffect(() => {
    // For same-page anchors, retry the navigation after the older rows mount.
    if (hiddenRows || !messageIdFromHash(window.location.hash)) return;
    const frame = requestAnimationFrame(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
    return () => cancelAnimationFrame(frame);
  }, [hiddenRows]);
`)

chat=replace(chat,`const target = resolveOverviewTarget(transcript, destination);
		if (target) jumpToSessionTarget(target, transcript, context);
	}, []);`,`let target = resolveOverviewTarget(transcript, destination);
		if (!target && hiddenRows) {
			flushSync(showFullHistory);
			target = resolveOverviewTarget(transcript, destination);
		}
		if (target) jumpToSessionTarget(target, transcript, context);
	}, [hiddenRows, showFullHistory]);`)

chat=replace(chat,'<SessionFind scopeRef={sessionFindScopeRef} scrollContextRef={scrollContextRef} />',
  '<SessionFind scopeRef={sessionFindScopeRef} scrollContextRef={scrollContextRef} onOpenHistory={showFullHistory} />')
chat=replace(chat,'{renderTranscriptFlow([...transcriptRows.map(',`
  {hiddenRows > 0 && <button type="button" data-testid="desktop-load-earlier" data-session-find-exclude=""
    className="mb-4 self-center rounded-full border px-3 py-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
    onClick={() => setEarlierRows(count => Math.max(0, count - 40))}>
    Load older messages ({hiddenRows})
  </button>}
  {renderTranscriptFlow([...transcriptRows.slice(hiddenRows).map(`)

find=replace(find,'export function SessionFind({ scopeRef, scrollContextRef }: {',
  'export function SessionFind({ scopeRef, scrollContextRef, onOpenHistory }: {\n\tonOpenHistory?: () => void;')
find=replace(find,'\t\t\tsetOpen(true);','\t\t\tonOpenHistory?.();\n\t\t\tsetOpen(true);')
find=replace(find,'}, [open, controller, scopeRef]);','}, [open, controller, scopeRef, onOpenHistory]);')
writeFileSync(findPath,find)
writeFileSync(chatPath,chat)

const layout=join(folder,'app/layout.tsx')
writeFileSync(layout,replace(readFileSync(layout,'utf8'),'title: "Learning Harness"','title: "Harness Pocket"'))
copyFileSync(new URL('../brand/mark.tsx',import.meta.url),join(folder,'components/lh-mark.tsx'))
copyFileSync(new URL('../brand/icon.svg',import.meta.url),join(folder,'app/icon.svg'))
