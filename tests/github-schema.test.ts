import { validate } from "@octokit/graphql-schema";
import { expect, it } from "vitest";
import { viewedQuery } from "../server/adapters/pullData.ts";
import { mutations, mutationQuery } from "../server/adapters/pulls.ts";
import { watchQuery } from "../server/features/runs/watchRead.ts";

const documents = {
  watch: watchQuery,
  viewed: viewedQuery,
  ...Object.fromEntries(mutations.map((name) => [name, mutationQuery(name)])),
};

it.each(Object.entries(documents))(
  "validates the %s operation against GitHub's schema",
  (_, document) => {
    expect(validate(document).map((error) => error.message)).toEqual([]);
  },
);
