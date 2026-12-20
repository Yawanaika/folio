import { z } from "zod";
import { MIN_PASSWORD_LENGTH } from "@/server/auth/password";

export const loginInput = z.union([
  z.object({
    challengeToken: z.string().min(10).max(2048),
    totpCode: z.string().trim().min(6, "请输入 6 位验证码或恢复码").max(32),
  }),
  z.object({
    username: z.string().trim().min(1, "请输入用户名").max(80),
    password: z.string().min(1, "请输入密码").max(128),
    totpCode: z.string().trim().min(6).max(32).optional(),
  }),
]);

export const loginRouteInput = z.union([
  z.object({
    useChallengeCookie: z.literal(true),
    totpCode: z.string().trim().min(6, "请输入 6 位验证码或恢复码").max(32),
  }),
  loginInput,
]);

export const changePasswordInput = z.object({
  currentPassword: z.string().min(1, "请输入当前密码").max(128),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `新密码至少需要 ${MIN_PASSWORD_LENGTH} 个字符`)
    .max(128, "新密码过长"),
});

export const totpActionInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("setup"),
  }),
  z.object({
    action: z.literal("enable"),
    secret: z.string().trim().min(16, "密钥无效").max(128),
    code: z.string().trim().min(6, "请输入 6 位动态验证码").max(16),
    currentPassword: z.string().min(1, "请输入当前密码").max(128),
  }),
  z.object({
    action: z.literal("disable"),
    currentPassword: z.string().min(1, "请输入当前密码").max(128),
    code: z.string().trim().min(6, "请输入验证码或恢复码").max(32),
  }),
  z.object({
    action: z.literal("regenerate_recovery"),
    currentPassword: z.string().min(1, "请输入当前密码").max(128),
    code: z.string().trim().min(6, "请输入当前 6 位动态验证码").max(16),
  }),
]);

export type LoginInput = z.infer<typeof loginInput>;
export type ChangePasswordInput = z.infer<typeof changePasswordInput>;
export type TotpActionInput = z.infer<typeof totpActionInput>;

export interface AdminProfileDto {
  id: number;
  username: string;
  displayName: string;
  avatar: string;
}

export interface TotpStatusDto {
  enabled: boolean;
  recoveryCodesRemaining: number;
}

export interface TotpSetupDto {
  secret: string;
  otpAuthUri: string;
  issuer: string;
  accountName: string;
}

export type LoginResult =
  | {
      requiresTotp: false;
      user: AdminProfileDto;
      token: string;
      returnTo?: string;
    }
  | {
      requiresTotp: true;
      challengeToken: string;
    };

export interface PendingTotpChallengeInfo {
  username: string;
  provider: string | null;
  returnTo: string;
}
