import { z } from "zod";
import { MIN_PASSWORD_LENGTH } from "@/server/auth/password";

export const loginInput = z.object({
  username: z.string().trim().min(1, "请输入用户名").max(80),
  password: z.string().min(1, "请输入密码").max(128),
});

export const changePasswordInput = z.object({
  currentPassword: z.string().min(1, "请输入当前密码").max(128),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `新密码至少需要 ${MIN_PASSWORD_LENGTH} 个字符`)
    .max(128, "新密码过长"),
});

export type LoginInput = z.infer<typeof loginInput>;
export type ChangePasswordInput = z.infer<typeof changePasswordInput>;

export interface AdminProfileDto {
  id: number;
  username: string;
  displayName: string;
  avatar: string;
}
