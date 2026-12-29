// Keep the complete session in the model. Mount older Markdown on request.
export function chatSource(source){
  const rows='const { rows: transcriptRows, reportDemoOpen } = useDemoTranscriptRows(messages, replayDemoIds, surfaceTarget);'
  const render='{renderTranscriptFlow([...transcriptRows.map('
  if(!source.includes(rows)||!source.includes(render))throw Error('Pinned transcript markup changed.')
  return source.replace(rows,rows+`
  const [hidden, setHidden] = useState(() => {
    let remaining = 16000;
    let start = transcriptRows.length;
    while (start > 0 && transcriptRows.length - start < 24) {
      const cost = JSON.stringify(transcriptRows[start - 1].message.parts).length;
      if (transcriptRows.length - start >= 4 && cost > remaining) break;
      remaining -= cost;
      start--;
    }
    return start;
  });
  const hiddenHistoryRows = replayDemoIds.length ? 0 : Math.min(hidden, Math.max(0, transcriptRows.length - 4));
  const visibleTranscriptRows = transcriptRows.slice(hiddenHistoryRows);
`).replace(render,`
  {hiddenHistoryRows > 0 && <button type="button" className="lh-history-more"
    onClick={() => setHidden(count => Math.max(0, count - 40))}>Load older messages ({hiddenHistoryRows})</button>}
  {renderTranscriptFlow([...visibleTranscriptRows.map(`)
}
