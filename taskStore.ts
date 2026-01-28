/**
 * 抓取任务状态管理 Store
 * 使用 zustand + immer + persist 实现任务状态的全局管理和持久化
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';

// ==================== 类型定义 ====================

export type TaskType = 'import' | 'price_update' | 'ai_cover_generation' | 'style_transfer';

export interface PriceUpdateAlbum {
  id: string;
  name: string;
  code: string;
  currentPrice?: string;
  newPrice?: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  error?: string;
}

export interface ScrapeTask {
  id: string;                    // 任务唯一 ID
  type?: TaskType;              // 任务类型
  url?: string;                   // 目标链接 (可选)
  scopePrompt?: string;           // 提取范围描述 (可选)
  albums?: PriceUpdateAlbum[];    // 待更新的相册列表 (价格更新任务专用)
  
  // AI 生成任务特定字段
  albumId?: string;           // 正在处理的相册 ID
  albumName?: string;         // 相册名称，用于通知
  sourceImagePath?: string;   // 用户上传的参考图路径
  generatedImagePath?: string;// AI 生成的结果图路径

  successCount?: number;          // 成功数量
  failedCount?: number;           // 失败数量
  status: TaskStatus;            // 任务状态
  progress: number;              // 进度百分比 (0-100)
  message: string;               // 当前状态描述
  result?: any;                  // 抓取结果（CSV 数据）
  error?: string;                // 错误信息
  createdAt: string;             // 创建时间 (ISO 8601)
  completedAt?: string;          // 完成时间 (ISO 8601)
}

interface TaskStore {
  // 状态
  tasks: ScrapeTask[];
  
  // 操作
  addTask: (task: ScrapeTask) => void;
  updateTask: (id: string, updates: Partial<ScrapeTask>) => void;
  updateAlbumInTask: (taskId: string, albumId: string, updates: Partial<PriceUpdateAlbum>) => void;
  removeTask: (id: string) => void;
  clearCompletedTasks: () => void;
  
  // 查询
  getTask: (id: string) => ScrapeTask | undefined;
  getActiveTasks: () => ScrapeTask[];
  getCompletedTasks: () => ScrapeTask[];
  activeTaskCount: () => number;
}

// ==================== Store 实现 ====================

export const useTaskStore = create<TaskStore>()(
  persist(
    immer((set, get) => ({
      // 初始状态
      tasks: [],

      // 添加新任务
      addTask: (task: ScrapeTask) => {
        set((state) => {
          state.tasks.unshift(task); // 新任务放在最前面
        });
      },

      // 更新任务
      updateTask: (id: string, updates: Partial<ScrapeTask>) => {
        set((state) => {
          const task = state.tasks.find((t) => t.id === id);
          if (task) {
            Object.assign(task, updates);
            
            // 如果状态变为完成或失败，记录完成时间
            if (
              (updates.status === 'completed' || updates.status === 'failed') &&
              !task.completedAt
            ) {
              task.completedAt = new Date().toISOString();
            }
          }
        });
      },

      // 更新任务中的相册状态
      updateAlbumInTask: (taskId: string, albumId: string, updates: Partial<PriceUpdateAlbum>) => {
        set((state) => {
          const task = state.tasks.find((t) => t.id === taskId);
          if (task && task.albums) {
            const album = task.albums.find((a) => a.id === albumId);
            if (album) {
              Object.assign(album, updates);
            }
          }
        });
      },

      // 删除任务
      removeTask: (id: string) => {
        set((state) => {
          state.tasks = state.tasks.filter((t) => t.id !== id);
        });
      },

      // 清空已完成的任务
      clearCompletedTasks: () => {
        set((state) => {
          state.tasks = state.tasks.filter(
            (t) => t.status !== 'completed' && t.status !== 'failed' && t.status !== 'canceled'
          );
        });
      },

      // 获取指定任务
      getTask: (id: string) => {
        return get().tasks.find((t) => t.id === id);
      },

      // 获取活动中的任务（pending 或 processing）
      getActiveTasks: () => {
        return get().tasks.filter(
          (t) => t.status === 'pending' || t.status === 'processing'
        );
      },

      // 获取已完成的任务
      getCompletedTasks: () => {
        return get().tasks.filter((t) => t.status === 'completed');
      },

      // 获取活动任务数量
      activeTaskCount: () => {
        return get().getActiveTasks().length;
      },
    })),
    {
      name: 'scrape-tasks-storage', // localStorage key
      partialize: (state) => ({
        // 只持久化任务列表，不持久化函数
        tasks: state.tasks,
      }),
    }
  )
);

// ==================== 工具函数 ====================

/**
 * 生成任务 ID
 */
export function generateTaskId(): string {
  return `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * 创建新任务对象
 */
export function createTask(url: string, scopePrompt: string, type: 'import' | 'price_update' = 'import', albums?: PriceUpdateAlbum[]): ScrapeTask {
  return {
    id: generateTaskId(),
    type,
    url,
    scopePrompt,
    albums,
    status: 'pending',
    progress: 0,
    message: '任务已提交，等待处理...',
    createdAt: new Date().toISOString(),
  };
}

/**
 * 格式化任务创建时间
 */
export function formatTaskTime(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return '刚刚';
  if (diffMins < 60) return `${diffMins} 分钟前`;
  if (diffHours < 24) return `${diffHours} 小时前`;
  if (diffDays < 7) return `${diffDays} 天前`;
  
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * 获取任务状态的显示文本
 */
export function getStatusText(status: TaskStatus): string {
  const statusMap: Record<TaskStatus, string> = {
    pending: '等待中',
    processing: '处理中',
    completed: '已完成',
    failed: '失败',
    canceled: '已取消',
  };
  return statusMap[status] || '未知';
}

/**
 * 获取任务状态的颜色
 */
export function getStatusColor(status: TaskStatus): string {
  const colorMap: Record<TaskStatus, string> = {
    pending: 'text-yellow-500',
    processing: 'text-blue-500',
    completed: 'text-green-500',
    failed: 'text-red-500',
    canceled: 'text-gray-500',
  };
  return colorMap[status] || 'text-gray-500';
}
