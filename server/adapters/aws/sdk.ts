import {
  CloudWatchLogsClient,
  DescribeLogGroupsCommand,
  GetQueryResultsCommand,
  StartQueryCommand,
  StopQueryCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { fromIni } from "@aws-sdk/credential-providers";
import {
  loadSharedConfigFiles,
  type SharedConfigInit,
} from "@smithy/core/config";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Schema } from "effect";
import {
  AwsIdentity,
  type AwsTarget,
  type AwsProfile,
} from "../../../shared/aws.ts";

export async function profiles(paths: SharedConfigInit = {}) {
  const { configFile, credentialsFile } = await loadSharedConfigFiles({
    ...paths,
    ignoreCache: true,
  });

  const names = new Set([
    ...Object.keys(configFile),
    ...Object.keys(credentialsFile),
  ]);

  const items: AwsProfile[] = [];

  for (const name of names) {
    if (
      /^(sso-session|services|login-session)\./.test(name) ||
      !name ||
      name.length > 256
    )
      continue;
    const profile = configFile[name];
    items.push({
      name,
      region:
        profile?.region ||
        credentialsFile[name]?.region ||
        process.env.AWS_REGION ||
        process.env.AWS_DEFAULT_REGION ||
        "",
      sso: !!(profile?.sso_session || profile?.sso_start_url),
    });
  }

  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function login(profile: string, signal: AbortSignal) {
  await promisify(execFile)(
    "aws",
    ["sso", "login", "--profile", profile, "--no-cli-pager"],
    { timeout: 180000, signal, windowsHide: true },
  );
}

// Resolve once per operation so the identity check and the query use the same credentials.
export async function connect(target: AwsTarget, signal: AbortSignal) {
  const credentials = await fromIni({
    profile: target.profile,
    ignoreCache: true,
  })();

  const options = { region: target.region, credentials, maxAttempts: 1 };
  const sts = new STSClient(options);

  const { Account, Arn, UserId } = await sts
    .send(new GetCallerIdentityCommand({}), { abortSignal: signal })
    .finally(() => sts.destroy());

  const identity = Schema.decodeUnknownSync(AwsIdentity)({
    profile: target.profile,
    region: target.region,
    account: Account,
    arn: Arn,
    principal: UserId?.split(":")[0],
  });

  const logs = new CloudWatchLogsClient(options);

  return {
    identity,
    close: () => logs.destroy(),
    groups: (prefix: string, s: AbortSignal) =>
      logs.send(
        new DescribeLogGroupsCommand({
          logGroupNamePrefix: prefix || undefined,
          limit: 50,
        }),
        { abortSignal: s },
      ),
    start: (
      group: string,
      query: string,
      start: number,
      end: number,
      s: AbortSignal,
    ) =>
      logs.send(
        new StartQueryCommand({
          logGroupName: group,
          queryString: query,
          startTime: start,
          endTime: end,
        }),
        { abortSignal: s },
      ),
    poll: (queryId: string, s: AbortSignal) =>
      logs.send(new GetQueryResultsCommand({ queryId }), { abortSignal: s }),
    stop: (queryId: string) =>
      logs.send(new StopQueryCommand({ queryId }), {
        abortSignal: AbortSignal.timeout(5000),
      }),
  };
}
