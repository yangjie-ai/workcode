import { useEffect } from "react";
import type { ISettingService } from "@zcode/services";
import type { AppSettings, Locale } from "@zcode/shared";
import { logger } from "@/logger.js";
import {
  buildLoginApiKeySkipSettings,
  resolveLoginApiKeyDefaultProvider,
} from "@/login/LoginApiKeyForm.helpers.js";

/**
 * 启动时不强制显示登录首屏，等价于用户自己点了「暂时跳过」。
 *
 * 上游在首屏结束时做两件事，这里照做，走的是上游自己测过的那条路径：
 * 1. 写入运行域设置（上游的「暂时跳过」就是这一步）
 * 2. 首次启动时创建默认工作区
 *
 * 登录入口不受影响：侧栏和设置里照常可以登录，退出登录、登录过期时上游仍会弹出登录页。
 * 这里的改动范围只是「启动时不再强制」。
 */
export function useSgcodeStartupAutoSkip(options: {
  /** 启动门禁要求打开登录首屏时置为 true */
  requested: boolean;
  /** 处理完把 requested 置回 false */
  consume: () => void;
  allowOpenWorkspace: boolean;
  workspaceShellPath: string | null | undefined;
  providerFamilyDomain: AppSettings["providerFamilyDomain"] | null | undefined;
  locale: Locale;
  settingService: Pick<ISettingService, "update"> | undefined;
  ensureConversationWorkspace: () => Promise<unknown>;
  refreshSettings: () => Promise<unknown>;
}): void {
  const {
    requested,
    consume,
    allowOpenWorkspace,
    workspaceShellPath,
    providerFamilyDomain,
    locale,
    settingService,
    ensureConversationWorkspace,
    refreshSettings,
  } = options;

  useEffect(() => {
    if (!requested) return;
    consume();
    let cancelled = false;
    const run = async () => {
      // 只在运行域还没确认过时写，避免覆盖用户后来登录时选的域
      if (!providerFamilyDomain && settingService) {
        try {
          await settingService.update(
            buildLoginApiKeySkipSettings(resolveLoginApiKeyDefaultProvider(locale), Date.now()),
          );
        } catch (error) {
          logger.warn("[sgcode] 自动跳过登录首屏时写入运行域失败", { error: String(error) });
        }
        await refreshSettings();
      }
      if (cancelled || workspaceShellPath || !allowOpenWorkspace) return;
      try {
        await ensureConversationWorkspace();
      } catch (error) {
        logger.error("[sgcode] 自动跳过登录首屏后创建默认 workspace 失败", { error });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    requested,
    consume,
    allowOpenWorkspace,
    workspaceShellPath,
    providerFamilyDomain,
    locale,
    settingService,
    ensureConversationWorkspace,
    refreshSettings,
  ]);
}
