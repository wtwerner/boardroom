import { describe, expect, it } from "vitest";
import { type NightPostState, logPostPlan, nightPostPlan } from "./refresh-plan";

const upToDate: NightPostState = {
  movesKind: false,
  postFound: true,
  live: true,
  threadCopy: "found",
  announcement: "found",
  announceIn: "elsewhere",
  pings: true,
};

describe("nightPostPlan", () => {
  it("only edits a night whose post, thread copy and announcement are all up", () => {
    expect(nightPostPlan(upToDate)).toEqual([]);
    expect(nightPostPlan({ ...upToDate, threadCopy: "forum" })).toEqual([]);
    expect(nightPostPlan({ ...upToDate, announcement: "none", announceIn: "nowhere" })).toEqual([]);
    expect(nightPostPlan({ ...upToDate, announcement: "none", announceIn: "post's channel" })).toEqual([]);
  });

  it("posts a missing thread copy or announcement without a ping", () => {
    expect(nightPostPlan({ ...upToDate, threadCopy: "none" })).toEqual(["posts a copy of the post in its thread"]);
    expect(nightPostPlan({ ...upToDate, announcement: "deleted" })).toEqual(["posts its announcement again (no ping)"]);
    expect(nightPostPlan({ ...upToDate, announcement: "none" })).toEqual(["posts its announcement (no ping)"]);
  });

  it("doesn't announce a night that's over", () => {
    expect(nightPostPlan({ ...upToDate, live: false, announcement: "none" })).toEqual([]);
  });

  it("posts a deleted post again, pinging only where the night was never announced", () => {
    const deleted = { ...upToDate, postFound: false };
    expect(nightPostPlan(deleted)).toEqual(["posts it again with a new thread (the post was deleted)"]);
    expect(nightPostPlan({ ...deleted, announcement: "deleted" })).toEqual(["posts it again with a new thread (the post was deleted)", "posts its announcement again (no ping)"]);
    expect(nightPostPlan({ ...deleted, announcement: "none" })).toEqual(["posts it again with a new thread (the post was deleted)", "posts its announcement, with its ping"]);
  });

  it("pings on the post itself when the group announces nights nowhere else", () => {
    const deleted = { ...upToDate, postFound: false, announcement: "none" as const };
    expect(nightPostPlan({ ...deleted, announceIn: "nowhere" })).toEqual(["posts it again with a new thread (the post was deleted)", "the new post pings"]);
    expect(nightPostPlan({ ...deleted, announceIn: "post's channel" })).toEqual(["posts it again with a new thread (the post was deleted)"]);
    expect(nightPostPlan({ ...deleted, announceIn: "nowhere", pings: false })).toEqual(["posts it again with a new thread (the post was deleted)"]);
  });

  it("leaves a deleted post down once its night is over", () => {
    expect(nightPostPlan({ ...upToDate, postFound: false, live: false })).toEqual([]);
  });

  it("moves a night that changed kind, announcing it again with its ping", () => {
    expect(nightPostPlan({ ...upToDate, movesKind: true })).toEqual([
      "deletes its post, thread and announcement, and posts them again in the other kind's channels",
      "posts its announcement, with its ping",
    ]);
    expect(nightPostPlan({ ...upToDate, movesKind: true, live: false })).toEqual(["deletes its post, thread and announcement (it changed kind, and it's over)"]);
  });
});

describe("logPostPlan", () => {
  it("only edits a log post that's up with its thread copy", () => {
    expect(logPostPlan({ posts: 1, newestFound: true, threadCopy: "found" })).toEqual([]);
    expect(logPostPlan({ posts: 1, newestFound: true, threadCopy: "no thread" })).toEqual([]);
  });

  it("merges a night logged in batches, deleting the older posts", () => {
    expect(logPostPlan({ posts: 3, newestFound: true, threadCopy: "found" })).toEqual(["merges 3 posts into the newest and deletes the other 2"]);
  });

  it("posts a missing thread copy", () => {
    expect(logPostPlan({ posts: 1, newestFound: true, threadCopy: "deleted" })).toEqual(["posts a copy of the log in the night's thread"]);
  });

  it("never posts a deleted log post again", () => {
    expect(logPostPlan({ posts: 2, newestFound: false, threadCopy: "none" })).toEqual(["can't update it: the post was deleted (nothing is posted)"]);
  });
});
