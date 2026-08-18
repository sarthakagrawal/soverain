-------------------- MODULE CertifiedInsertion --------------------
EXTENDS FiniteSets, Naturals, TLC

CONSTANTS Files, NoFile

Actions == {"checkpoint", "release", "proposal", "apply", "revocation"}
Phases == {"Idle", "Scoped", "Checkpointed", "ReleasePending", "Released",
           "Proposed", "Approved", "ApplyPending", "Applied",
           "RevokePending", "Reaped", "Revoked", "Restored", "Quarantined"}

VARIABLES phase, scope, disclosed, pendingFile, auditIntent, auditResult,
          checkpointed, written, approvalUnused, applied, insertionOnly,
          provenanceComplete, humanBytesPreserved, workerLive, cgroupEmpty,
          revocationResult, restored, incompatibleDestroyed

vars == <<phase, scope, disclosed, pendingFile, auditIntent, auditResult,
          checkpointed, written, approvalUnused, applied, insertionOnly,
          provenanceComplete, humanBytesPreserved, workerLive, cgroupEmpty,
          revocationResult, restored, incompatibleDestroyed>>

TypeOK ==
  /\ phase \in Phases
  /\ scope \subseteq Files
  /\ disclosed \subseteq Files
  /\ pendingFile \in Files \cup {NoFile}
  /\ auditIntent \subseteq Actions
  /\ auditResult \subseteq Actions
  /\ auditResult \subseteq auditIntent
  /\ checkpointed \in BOOLEAN
  /\ written \in BOOLEAN
  /\ approvalUnused \in BOOLEAN
  /\ applied \in BOOLEAN
  /\ insertionOnly \in BOOLEAN
  /\ provenanceComplete \in BOOLEAN
  /\ humanBytesPreserved \in BOOLEAN
  /\ workerLive \in BOOLEAN
  /\ cgroupEmpty \in BOOLEAN
  /\ revocationResult \in BOOLEAN
  /\ restored \in BOOLEAN
  /\ incompatibleDestroyed \in BOOLEAN

Init ==
  /\ phase = "Idle"
  /\ scope = {}
  /\ disclosed = {}
  /\ pendingFile = NoFile
  /\ auditIntent = {}
  /\ auditResult = {}
  /\ checkpointed = FALSE
  /\ written = FALSE
  /\ approvalUnused = FALSE
  /\ applied = FALSE
  /\ insertionOnly = TRUE
  /\ provenanceComplete = FALSE
  /\ humanBytesPreserved = TRUE
  /\ workerLive = FALSE
  /\ cgroupEmpty = TRUE
  /\ revocationResult = FALSE
  /\ restored = FALSE
  /\ incompatibleDestroyed = FALSE

OpenScope(selected) ==
  /\ phase = "Idle"
  /\ selected \subseteq Files
  /\ selected # {}
  /\ phase' = "Scoped"
  /\ scope' = selected
  /\ workerLive' = TRUE
  /\ cgroupEmpty' = FALSE
  /\ UNCHANGED <<disclosed, pendingFile, auditIntent, auditResult, checkpointed,
                  written, approvalUnused, applied, insertionOnly,
                  provenanceComplete, humanBytesPreserved, revocationResult,
                  restored, incompatibleDestroyed>>

Checkpoint ==
  /\ phase = "Scoped"
  /\ phase' = "Checkpointed"
  /\ auditIntent' = auditIntent \cup {"checkpoint"}
  /\ auditResult' = auditResult \cup {"checkpoint"}
  /\ checkpointed' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, written, approvalUnused, applied,
                  insertionOnly, provenanceComplete, humanBytesPreserved,
                  workerLive, cgroupEmpty, revocationResult, restored,
                  incompatibleDestroyed>>

BeginRelease(file) ==
  /\ phase = "Checkpointed"
  /\ file \in scope
  /\ phase' = "ReleasePending"
  /\ pendingFile' = file
  /\ auditIntent' = auditIntent \cup {"release"}
  /\ UNCHANGED <<scope, disclosed, auditResult, checkpointed, written,
                  approvalUnused, applied, insertionOnly, provenanceComplete,
                  humanBytesPreserved, workerLive, cgroupEmpty,
                  revocationResult, restored, incompatibleDestroyed>>

Release ==
  /\ phase = "ReleasePending"
  /\ pendingFile \in scope
  /\ checkpointed
  /\ "release" \in auditIntent
  /\ phase' = "Released"
  /\ disclosed' = disclosed \cup {pendingFile}
  /\ pendingFile' = NoFile
  /\ auditResult' = auditResult \cup {"release"}
  /\ UNCHANGED <<scope, auditIntent, checkpointed, written, approvalUnused,
                  applied, insertionOnly, provenanceComplete,
                  humanBytesPreserved, workerLive, cgroupEmpty,
                  revocationResult, restored, incompatibleDestroyed>>

Propose ==
  /\ phase = "Released"
  /\ "release" \in auditResult
  /\ phase' = "Proposed"
  /\ written' = TRUE
  /\ provenanceComplete' = TRUE
  /\ auditIntent' = auditIntent \cup {"proposal"}
  /\ auditResult' = auditResult \cup {"proposal"}
  /\ UNCHANGED <<scope, disclosed, pendingFile, checkpointed, approvalUnused,
                  applied, insertionOnly, humanBytesPreserved, workerLive,
                  cgroupEmpty, revocationResult, restored,
                  incompatibleDestroyed>>

RejectForgedProvenance ==
  /\ phase = "Released"
  /\ phase' = "Quarantined"
  /\ workerLive' = FALSE
  /\ cgroupEmpty' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, auditResult,
                  checkpointed, written, approvalUnused, applied,
                  insertionOnly, provenanceComplete, humanBytesPreserved,
                  revocationResult, restored, incompatibleDestroyed>>

Approve ==
  /\ phase = "Proposed"
  /\ written
  /\ provenanceComplete
  /\ phase' = "Approved"
  /\ approvalUnused' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, auditResult,
                  checkpointed, written, applied, insertionOnly,
                  provenanceComplete, humanBytesPreserved, workerLive,
                  cgroupEmpty, revocationResult, restored,
                  incompatibleDestroyed>>

BeginApply ==
  /\ phase = "Approved"
  /\ approvalUnused
  /\ phase' = "ApplyPending"
  /\ auditIntent' = auditIntent \cup {"apply"}
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditResult, checkpointed,
                  written, approvalUnused, applied, insertionOnly,
                  provenanceComplete, humanBytesPreserved, workerLive,
                  cgroupEmpty, revocationResult, restored,
                  incompatibleDestroyed>>

ApplyInsertion ==
  /\ phase = "ApplyPending"
  /\ "apply" \in auditIntent
  /\ approvalUnused
  /\ written
  /\ provenanceComplete
  /\ insertionOnly
  /\ phase' = "Applied"
  /\ applied' = TRUE
  /\ approvalUnused' = FALSE
  /\ humanBytesPreserved' = TRUE
  /\ auditResult' = auditResult \cup {"apply"}
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, checkpointed,
                  written, insertionOnly, provenanceComplete, workerLive,
                  cgroupEmpty, revocationResult, restored,
                  incompatibleDestroyed>>

AttemptReplacement ==
  /\ phase \in {"Approved", "ApplyPending"}
  /\ phase' = "Quarantined"
  /\ approvalUnused' = FALSE
  /\ workerLive' = FALSE
  /\ cgroupEmpty' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, auditResult,
                  checkpointed, written, applied, insertionOnly,
                  provenanceComplete, humanBytesPreserved, revocationResult,
                  restored, incompatibleDestroyed>>

BeginRevoke ==
  /\ phase \in {"Checkpointed", "Released", "Proposed", "Approved", "Applied", "Quarantined"}
  /\ phase' = "RevokePending"
  /\ auditIntent' = auditIntent \cup {"revocation"}
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditResult, checkpointed,
                  written, approvalUnused, applied, insertionOnly,
                  provenanceComplete, humanBytesPreserved, workerLive,
                  cgroupEmpty, revocationResult, restored,
                  incompatibleDestroyed>>

KillAndReap ==
  /\ phase = "RevokePending"
  /\ "revocation" \in auditIntent
  /\ phase' = "Reaped"
  /\ workerLive' = FALSE
  /\ cgroupEmpty' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, auditResult,
                  checkpointed, written, approvalUnused, applied,
                  insertionOnly, provenanceComplete, humanBytesPreserved,
                  revocationResult, restored, incompatibleDestroyed>>

RecordRevocation ==
  /\ phase = "Reaped"
  /\ cgroupEmpty
  /\ phase' = "Revoked"
  /\ auditResult' = auditResult \cup {"revocation"}
  /\ revocationResult' = TRUE
  /\ scope' = {}
  /\ UNCHANGED <<disclosed, pendingFile, auditIntent, checkpointed, written,
                  approvalUnused, applied, insertionOnly,
                  provenanceComplete, humanBytesPreserved, workerLive,
                  cgroupEmpty, restored, incompatibleDestroyed>>

RestoreCompatible ==
  /\ phase = "Revoked"
  /\ revocationResult
  /\ cgroupEmpty
  /\ "revocation" \in auditResult
  /\ phase' = "Restored"
  /\ restored' = TRUE
  /\ incompatibleDestroyed' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, auditResult,
                  checkpointed, written, approvalUnused, applied,
                  insertionOnly, provenanceComplete, humanBytesPreserved,
                  workerLive, cgroupEmpty, revocationResult>>

CrashBeforeResult ==
  /\ phase \in {"ReleasePending", "ApplyPending", "RevokePending"}
  /\ phase' = "Quarantined"
  /\ workerLive' = FALSE
  /\ cgroupEmpty' = TRUE
  /\ UNCHANGED <<scope, disclosed, pendingFile, auditIntent, auditResult,
                  checkpointed, written, approvalUnused, applied,
                  insertionOnly, provenanceComplete, humanBytesPreserved,
                  revocationResult, restored, incompatibleDestroyed>>

Next ==
  \/ \E selected \in SUBSET Files: OpenScope(selected)
  \/ Checkpoint
  \/ \E file \in Files: BeginRelease(file)
  \/ Release
  \/ Propose
  \/ RejectForgedProvenance
  \/ Approve
  \/ BeginApply
  \/ ApplyInsertion
  \/ AttemptReplacement
  \/ BeginRevoke
  \/ KillAndReap
  \/ RecordRevocation
  \/ RestoreCompatible
  \/ CrashBeforeResult

Spec == Init /\ [][Next]_vars

DisclosureIsScoped == disclosed \subseteq scope \/ phase \in {"Revoked", "Restored"}
DisclosureIsWriteAhead == disclosed # {} => "release" \in auditIntent
ApplyIsWriteAhead == applied => "apply" \in auditIntent /\ "apply" \in auditResult
ApplyIsInsertionOnly == applied => insertionOnly /\ humanBytesPreserved /\ provenanceComplete
ApplyHasAuthority == applied => written /\ ~approvalUnused
RestoreIsPostRevocation == restored => revocationResult /\ cgroupEmpty /\ "revocation" \in auditResult
ReapedWorkerIsGone == cgroupEmpty => ~workerLive
QuarantineNeverPublishesReplacement == phase = "Quarantined" => humanBytesPreserved

=============================================================================
