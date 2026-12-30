# Conversation and graph sync verification

## User-visible contract

A lesson is identified by its ID. Titles can repeat. Each profile remembers its own deletions. A lesson with a different ID remains separate, even if its text matches another lesson.

| Event | Result |
| --- | --- |
| Delete a synced lesson on one device | That profile removes the lesson and suppresses later imports of its ID. The other profile can keep editing it. |
| Delete that ID separately on both devices | Both profiles suppress it. Dropbox files can remain. A fresh profile can import those files. |
| Delete just one offline copy | Only its specific ID is hidden on that profile. Keep the same ID on both devices to continue a shared lesson. |
| Delete a file directly in cloud storage | This carries no deletion instruction. A publisher can recreate the file. |
| Finish a reply on iPad | Intermediate saves stay local while the reply runs. The completed turn or interrupted work is queued for transfer. The desktop also checks Dropbox filenames with the English “conflicted copy” suffix using the same ID and ancestry rules. |
| Change only a side thread | The conversation revision changes. A peer that receives the descendant adopts the whole thread even when the main message count and lesson timestamp are unchanged. |
| Edit both devices offline | A continuation containing both histories wins. Incompatible histories produce an offline copy with an ID based on the losing revision. Main and side work on divergent branches can appear in separate lessons. Concurrent title-only changes can resolve to one title. |
| Return to an older cloud snapshot | A known ancestor cannot replace its descendant. A missing or unreadable folder can delay delivery indefinitely. |
| Files returns old contents | A content-specific desktop delivery can advance the same ID. If even the directory listing is old, Refresh from Files accepts selected snapshots under the same merge rules. |
| Extract with graph sync enabled | Both apps use the same tutor-prose fingerprint and token estimate. A completed extraction counts even with zero citations. A changed message becomes uncovered until its new content is processed. |
| Remove a graph item | Graph sync is additive. An existing remote copy can bring it back. |
| See Folder checked | The device checked the files available locally. This is not an acknowledgement from another device. Older iPad builds use the label Synced. |

On iPad the removed flag is stored alongside the local lesson index. On desktop an absent lesson with retained sync metadata suppresses reimport. Clearing a profile, deleting metadata or reinstalling without the original data can lose this protection. A desktop lesson deleted before it acquired sync metadata has no durable deletion marker. Neither action erases published data from cloud storage.

## Executable specification

Run from the repository root with Node 24.

```sh
node tests/sync-model.mjs
node tests/replication.test.mjs
node tests/graph-sync.test.mjs
```

The Actions host jobs run the checker. The packaged integration test in `tests/independent.mjs` drives the actual iPad web bundle and desktop server with simulated providers. It posts a desktop side question, opens the history bubble in the already open iPad lesson, replies there, compares complete thread payloads, and checks that the main message count stays fixed.

### State and transition relation

For a fixed lesson ID the model state is (two replicas, two publication slots, set of previously published frames). Each replica has a head, conflict copies, an edit flag and a local deletion flag. Both begin at one common revision. Each can append one unique main or side message. All four choices of edit kinds are checked. A publish replaces that writer's slot. A receive may choose any previously published frame, including one already received. A local deletion clears the local view and blocks further delivery to that ID. A delayed device takes no steps. Restart with unchanged durable state is a stutter. The checker exhausts the reachable state graph until no unseen state remains, with no schedule depth cutoff within these bounds.

The receive step calls the production merge function. The independent oracle uses authored message identities and set inclusion, without using revision order to choose a winner. Invariants include no repeated message ID within a history, no self-parent, at most one backup for this two-edit conflict, preservation of delivered edits across the head and backup, replay idempotence, local deletion stability and ancestor rejection. At every live pair of states the checker forces an exchange of current heads and checks that the resulting heads agree and the union of separately delivered backups preserves the edits. This is a quiescent convergence check conditional on delivery.

The checker also compares all pairs of histories with zero through three main and side additions, and checks both associations of set union over every triple of subsets of two propositions, one chain and one source. Additional adapter tests cover iPad busy deferral, rollback, restart and deletion, desktop deletion with a late conflict, folder changes and partial files. The graph model assumes consistent metadata for each ID. The ordering of graph rows, local labels and competing edits to metadata are outside its equality relation.

### Counterexamples and repairs

* A conflict winner can reach a device before the losing branch file. A plain parent list made that losing revision look like a fully incorporated ancestor. New frames identify forked revisions separately. A device still holding the loser can save it immediately under the same deterministic backup ID. Older clients can discard the optional metadata.
* Desktop conflict generation previously checked file existence only. It could regenerate a locally removed backup. It now checks the retained metadata as well.
* Two independently stamped histories with identical main text and a strictly longer side thread previously created a needless fork. The comparison now requires containment of both main and side histories.
* iPad scans can encounter a busy lesson or yield while saving a fork. A deferred comparison no longer counts as a completed check. Manual checks discard the in-memory read cache.

### Evidence and limits

The model passed 632 reachable states and 5,040 transitions, 256 ordered history pairs and 4,096 graph triples. The real folder incident produced a concrete counterexample to the claim that a completed local scan implies delivery. The iPad retained an ancestor while the newer snapshot was present in the PC mirror. Their main histories were identical. No internal trace of the iPad Files provider was available to establish which layer withheld the revision.

These results cover the stated finite protocol and tests. They do not prove arbitrary numbers of writers, overlapping generations of conflicts, power loss between separate file writes, malicious files, provider freshness, or unconditional eventual delivery. Convergence requires access to the same folder, delivery of valid current snapshots, available storage, and continued scans after edits stop. The optional browser host queue has a separate transport and test suite. The model excludes inference, provider billing and account state.
