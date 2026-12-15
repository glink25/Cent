import assert from "node:assert/strict";
import test from "node:test";
import {
    folderIdentityKey,
    folderMembers,
} from "../../../apps/cent/src/api/endpoints/folder/identity.ts";

test("folder members preserve order and numeric authors from disk", () => {
    const meta = {
        _webDAVUserAliases: ["Alice", "42"],
        personal: { Zoe: {}, Bob: {} },
    };
    const bills = [
        { id: "b", time: 3, creatorId: "me" },
        { id: "a", time: 1, creatorId: 42 },
        { id: "c", time: 2, creatorId: "Carol" },
    ];
    const zen = [{ id: "z", time: 0, userId: "Dana" }];
    assert.deepEqual(folderMembers(meta, bills, zen), [
        "Alice",
        42,
        "Bob",
        "Zoe",
        "Carol",
        "me",
        "Dana",
    ]);
    assert.deepEqual(folderMembers({}, [], []), ["me"]);
    assert.notEqual(
        folderIdentityKey("a-b", "c"),
        folderIdentityKey("a", "b-c"),
    );
});
