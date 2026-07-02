import type { NextApiRequest, NextApiResponse } from 'next';
import {
  getBootstrapAdmin,
  setSessionCookie,
  verifyLogin,
  verifyMemberPassword,
} from '@/lib/auth';
import { getDefaultProjectId } from '@/lib/projects';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { logAuthDiagnostic } from '@/lib/authDiagnostics';

const normalizeLoginIdentifier = (value: any) => String(value || '').trim();

const getMemberUsername = (member: any) =>
  normalizeLoginIdentifier(member?.username || member?.email);

const verifyMemberLogin = async (username: string, password: string) => {
  const config: any = await getPlatformConfigValue('user', 'default', {
    cache: false,
  }).catch(() => ({}));
  const members = Array.isArray(config.members) ? config.members : [];
  const member = members.find(
    (item: any) => getMemberUsername(item) === username,
  );
  if (!member) return null;
  const passwordHash = String(member.passwordHash || '').trim();
  const expectedPassword =
    String(member.password || '').trim() ||
    process.env.BOOTSTRAP_MEMBER_PASSWORD ||
    process.env.MEMBER_DEFAULT_PASSWORD ||
    '';
  const passwordMatched = passwordHash
    ? verifyMemberPassword(password, passwordHash)
    : Boolean(expectedPassword && password === expectedPassword);
  if (!passwordMatched) return null;
  const roles =
    Array.isArray(member.roles) && member.roles.length
      ? member.roles
      : [config.defaultRole || 'analyst'];
  return {
    userId: `member-${username}`,
    username,
    email: username,
    displayName: member.displayName || username,
    roles,
    workspaceId: getBootstrapAdmin().workspaceId,
  };
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { username, email, password } = req.body || {};
  const normalizedUsername = normalizeLoginIdentifier(username || email);
  const normalizedPassword = String(password || '');
  const user =
    verifyLogin(normalizedUsername, normalizedPassword) ||
    (await verifyMemberLogin(normalizedUsername, normalizedPassword));
  if (!user) {
    logAuthDiagnostic({
      action: 'login',
      status: 'failed',
      email: normalizedUsername,
      reason: 'invalid_credentials',
      req,
    });
    res.status(401).json({
      error: '用户名或密码错误，请确认账号已启用并使用正确密码。',
    });
    return;
  }

  const sessionUser = {
    ...user,
    currentProjectId: await getDefaultProjectId(user),
  };
  setSessionCookie(res, sessionUser);
  logAuthDiagnostic({
    action: 'login',
    status: 'success',
    email: sessionUser.email,
    userId: sessionUser.userId,
    roles: sessionUser.roles,
    projectId: sessionUser.currentProjectId,
    req,
  });
  res.status(200).json({ user: sessionUser });
}
