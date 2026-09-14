from hashlib import sha256
from itertools import permutations
from pathlib import Path


def separated(schedule):
    remaining = 1
    checked = {}
    for actor, phase in schedule:
        if phase == "check":
            checked[actor] = remaining > 0
        elif checked[actor]:
            remaining -= 1
    return remaining


def atomic(schedule):
    remaining = 1
    for actor in schedule:
        if remaining > 0:
            remaining -= 1
    return remaining


events = (("A", "check"), ("A", "commit"), ("B", "check"), ("B", "commit"))
schedules = [
    schedule
    for schedule in permutations(events)
    if all(
        schedule.index((actor, "check")) < schedule.index((actor, "commit"))
        for actor in ("A", "B")
    )
]
atomic_schedules = list(permutations(("A", "B")))
violating = [schedule for schedule in schedules if separated(schedule) < 0]
atomic_violating = [schedule for schedule in atomic_schedules if atomic(schedule) < 0]

assert len(schedules) == len(set(schedules)) == 6
assert len(atomic_schedules) == 2
assert len(violating) == 4
assert len(atomic_violating) == 0

digest = sha256(Path(__file__).read_bytes()).hexdigest()
print("#!renown/1.1")
print("# E00: finite admission model result\n")
print(
    "{<Executed with Python's standard library. The model begins with one available "
    "seat and two actors, each requesting one seat. Separated check/commit events "
    "preserve each actor's local order; the alternative combines the check and update "
    "into one atomic event. ^evidence ^bounded-model ^experiment-result>}\n"
)
print(
    f"{{<Enumerated {len(schedules)} separated schedules; {len(violating)} finish "
    f"with negative remaining capacity. Enumerated {len(atomic_schedules)} atomic "
    f"schedules; {len(atomic_violating)} violate capacity. These are exhaustive "
    "counts for the declared finite schedules, not probabilities for a real scheduler. "
    "^evidence ^measurement ^experiment-result>}\n"
)
print("| Separated schedule | Remaining capacity |")
print("| --- | --- |")
for schedule in schedules:
    label = " -> ".join(f"{actor}.{phase}" for actor, phase in schedule)
    print(f"| {label} | {separated(schedule)} |")
print(
    "\n{<The model exhibits why a check that was correct for an earlier state can "
    "fail to justify a later effect. The atomic alternative preserves the bound in "
    "this model. This result does not verify a Rust broker, Lean theorem, database "
    "transaction, crash protocol, proof token, source parser, or operating-system "
    "enforcement. Those remain separate experiments. ^conclusion ^limits>}\n"
)
print(f"{{<Script SHA-256: {digest}. ^evidence ^source-digest>}}")
