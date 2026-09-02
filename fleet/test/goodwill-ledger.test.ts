import { ledgerContract } from "../../packages/goodwill-core/test/ledger-contract.ts";
import { FleetGoodwillLedger } from "../src/goodwill/ledger.ts";
import { GoodwillStore } from "../src/goodwill/store.ts";

ledgerContract("Fleet SQLite Goodwill ledger adapter", () => new FleetGoodwillLedger(new GoodwillStore(":memory:")));
