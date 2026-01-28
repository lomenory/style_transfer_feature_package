/**
 * 抓取任务管理 Hook
 * 封装任务提交、轮询、取消等逻辑
 */

import { useEffect, useCallback, useRef } from 'react';
import { toast } from 'react-hot-toast';
import { useTaskStore, createTask, ScrapeTask } from './taskStore';
import { projectId, publicAnonKey } from '/utils/supabase/info';
import { submitCoverGenerationJob, checkCoverGenerationJob, submitStyleTransferJob, checkStyleTransferJob, uploadImage } from '@/lib/api';
import imageCompression from 'browser-image-compression';
import { Model } from '@/lib/types';

// ==================== 配置 ====================

const API_BASE_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e8e3ddc6/api/scrape`;
const POLL_INTERVAL = 15000; // 15秒轮询一次
const SCRAPER_API_URL = import.meta.env.VITE_SCRAPER_API_URL || 'https://d6n6zs7gjp.coze.site/run';
const SCRAPER_API_TOKEN = import.meta.env.VITE_SCRAPER_API_TOKEN;

// Common headers for Supabase Functions
const BASE_HEADERS = {
  'Content-Type': 'application/json',
  'Authorization': `Bearer ${publicAnonKey}`,
  ...(SCRAPER_API_TOKEN ? { 'x-coze-token': SCRAPER_API_TOKEN } : {})
};

// ==================== API 函数 ====================

/**
 * 启动抓取任务
 * 注意：这个函数需要根据你的后端实现进行调整
 * 如果后端尚未实现异步接口，这里提供了一个临时的前端模拟方案
 */
async function startScrapeTask(url: string, scopePrompt: string, clientTaskId?: string, type: 'import' | 'price_update' = 'import'): Promise<string> {
  // 方案 A: 如果后端已实现异步接口
  try {
    const response = await fetch(`${API_BASE_URL}/start`, {
      method: 'POST',
      headers: BASE_HEADERS,
      body: JSON.stringify({ url, scope_prompt: scopePrompt, clientTaskId, type }),
    });
    
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const data = await response.json();
    return data.taskId;
  } catch (error) {
    // 方案 B: 如果后端未实现，使用前端临时方案
    console.warn('后端异步接口未实现，使用前端临时方案');
    
    // 生成临时任务 ID
    const taskId = `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // 在后台异步调用原始 API
    callOriginalScraperAPI(taskId, url, scopePrompt);
    
    return taskId;
  }
}

/**
 * 临时方案：直接调用原始抓取 API（仅在后端未实现时使用）
 */
async function callOriginalScraperAPI(taskId: string, url: string, scopePrompt: string) {
  const { updateTask } = useTaskStore.getState();
  
  try {
    updateTask(taskId, {
      status: 'processing',
      progress: 10,
      message: '正在连接抓取服务...',
    });
    
    const response = await fetch(SCRAPER_API_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SCRAPER_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url, scope_prompt: scopePrompt }),
    });
    
    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }
    
    const result = await response.json();
    
    // 解析 CSV 数据
    let csvData = result;
    if (typeof result === 'object' && result.data) {
      csvData = result.data;
    } else if (typeof result === 'object' && result.csv) {
      csvData = result.csv;
    }
    
    updateTask(taskId, {
      status: 'completed',
      progress: 100,
      message: '抓取完成',
      result: csvData,
    });
    
    // 显示成功通知
    toast.success('链接抓取完成！', {
      duration: 5000,
      position: 'bottom-right',
    });
    
  } catch (error) {
    console.error('抓取失败:', error);
    updateTask(taskId, {
      status: 'failed',
      progress: 0,
      message: '抓取失败',
      error: error instanceof Error ? error.message : '未知错误',
    });
    
    toast.error('链接抓取失败，请重试', {
      duration: 5000,
      position: 'bottom-right',
    });
  }
}

/**
 * 查询任务状态
 */
async function fetchTaskStatus(taskId: string): Promise<Partial<ScrapeTask> | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/status/${taskId}`, {
      headers: BASE_HEADERS
    });
    
    if (!response.ok) {
      if (response.status === 404) {
        return null; // 任务不存在
      }
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const data = await response.json();
    return {
      status: data.status,
      progress: data.progress,
      message: data.message,
      error: data.error,
    };
  } catch (error) {
    console.error('查询任务状态失败:', error);
    return null;
  }
}

/**
 * 获取任务结果
 */
async function fetchTaskResult(taskId: string): Promise<any> {
  const response = await fetch(`${API_BASE_URL}/result/${taskId}`, {
    headers: BASE_HEADERS
  });
  
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  
  const contentType = response.headers.get('content-type');
  if (contentType?.includes('application/json')) {
    return await response.json();
  } else {
    return await response.text(); // CSV 文本
  }
}

/**
 * 取消任务
 */
async function cancelTask(taskId: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/cancel/${taskId}`, {
      method: 'POST',
      headers: BASE_HEADERS
    });
    
    if (response.status === 404) {
      // 任务不存在，视为已取消成功（本地直接移除/标记）
      return true;
    }

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const data = await response.json();
    return data.success;
  } catch (error) {
    console.error('取消任务失败:', error);
    // 如果是网络错误，可能无法确认，但为了用户体验，如果 404 已处理，这里一般是其他错误
    return false;
  }
}

// ==================== Hook 实现 ====================

export function useScrapeTasks() {
  const {
    tasks,
    addTask,
    updateTask,
    updateAlbumInTask,
    removeTask,
    clearCompletedTasks,
    getActiveTasks,
    activeTaskCount: activeTaskCountFn, // Function reference
  } = useTaskStore();

  // Reactive state for count
  const activeTaskCount = useTaskStore(state => state.activeTaskCount());

  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  /**
   * 提交新任务
   */
  const submitTask = useCallback(async (url: string, scopePrompt: string, type: 'import' | 'price_update' = 'import') => {
    try {
      // 创建任务对象
      const task = createTask(url, scopePrompt, type as any);
      
      // 添加到 store
      addTask(task);
      
      // 调用后端启动任务，传入前端生成的 ID 以保持一致
      const taskId = await startScrapeTask(url, scopePrompt, task.id, type);
      
      // 如果后端返回的 taskId 与前端生成的不同，更新 store (通常应该相同)
      if (taskId !== task.id) {
        updateTask(task.id, { id: taskId });
      }
      
      toast.success('任务已提交，正在后台处理...', {
        duration: 3000,
        position: 'bottom-right',
      });
      
      return taskId;
    } catch (error) {
      console.error('提交任务失败:', error);
      toast.error('任务提交失败，请重试', {
        duration: 5000,
        position: 'bottom-right',
      });
      throw error;
    }
  }, [addTask, updateTask]);

  /**
   * 提交 AI 封面生成任务
   */
  const submitAICoverTask = useCallback(async (album: Model, sourceFile: File) => {
    const clientTaskId = `ai_cover_${Date.now()}`;

    // 0. 初始化任务
    const task: ScrapeTask = {
      id: clientTaskId,
      type: 'ai_cover_generation',
      status: 'pending',
      progress: 5,
      message: '正在准备...',
      createdAt: new Date().toISOString(),
      albumId: album.id,
      albumName: album.name,
    };
    addTask(task);

    try {
        // 1. 压缩并上传参考图
        updateTask(clientTaskId, { status: 'processing', message: '正在压缩参考图...' });
        const options = {
          maxSizeMB: 0.5,
          maxWidthOrHeight: 1024,
          useWebWorker: true
        };
        const compressedFile = await imageCompression(sourceFile, options);

        updateTask(clientTaskId, { message: '正在上传参考图...' });
        const sourcePath = await uploadImage(compressedFile);

        updateTask(clientTaskId, { 
            sourceImagePath: sourcePath,
            message: '正在提交 AI 任务...' 
        });

        // 2. 调用后端提交任务
        const serverJobId = await submitCoverGenerationJob(sourcePath, 'default');
        
        updateTask(clientTaskId, { 
          id: serverJobId, // 使用后端返回的真实 jobId 更新
          status: 'processing',
          progress: 15,
          message: 'AI 正在生成中...'
        });
        
        toast.success('封面生成任务已提交，正在后台处理...', {
          duration: 3000,
          position: 'bottom-right',
        });
        return serverJobId;
    } catch (error: any) {
        updateTask(clientTaskId, { status: 'failed', message: '提交失败', error: error.message || '未知错误' });
        toast.error('任务提交失败');
        throw error;
    }
  }, [addTask, updateTask]);

  /**
   * 提交价格更新任务
   */
  const submitPriceUpdateTask = useCallback(async (albums: any[]) => {
      try {
          // Import PriceUpdateAlbum type if needed, or cast
          const priceAlbums = albums.map(a => ({
              id: a.id,
              name: a.name,
              code: a.code,
              currentPrice: a.price,
              status: 'pending' as const
          }));

          // Create task with albums
          const task = createTask('', '', 'price_update', priceAlbums);
          addTask(task);
          
          toast.success('价格更新任务已创建');
          return task.id;
      } catch (error) {
          console.error("Failed to create price update task", error);
          toast.error("创建任务失败");
          throw error;
      }
  }, [addTask]);

  /**
   * 提交风格迁移任务
   */
  const submitStyleTransferTask = useCallback(async (album: Model, referenceImageUrl: string, subjectFile: File) => {
    const clientTaskId = `style_transfer_${Date.now()}`;

    // 0. 初始化任务
    const task: ScrapeTask = {
      id: clientTaskId,
      type: 'style_transfer',
      status: 'pending',
      progress: 5,
      message: '正在准备...',
      createdAt: new Date().toISOString(),
      albumId: album.id,
      albumName: album.name,
    };
    addTask(task);

    try {
        // 1. 压缩并上传主体图片
        updateTask(clientTaskId, { status: 'processing', message: '正在压缩主体图片...' });
        const options = {
          maxSizeMB: 0.5,
          maxWidthOrHeight: 1024,
          useWebWorker: true
        };
        const compressedFile = await imageCompression(subjectFile, options);

        updateTask(clientTaskId, { message: '正在上传主体图片...' });
        const subjectPath = await uploadImage(compressedFile);

        updateTask(clientTaskId, { 
            message: '正在提交风格迁移任务...' 
        });

        // 2. 调用后端提交任务
        // referenceImageUrl 可能是完整 URL 或路径，需要提取路径
        let referencePath = referenceImageUrl;
        if (referenceImageUrl.includes('/storage/v1/object/public/')) {
            // 从公开 URL 中提取路径
            const parts = referenceImageUrl.split('/storage/v1/object/public/');
            if (parts.length > 1) {
                const pathParts = parts[1].split('/');
                // 移除 bucket 名称
                pathParts.shift();
                referencePath = pathParts.join('/');
            }
        }
        
        const serverJobId = await submitStyleTransferJob(referencePath, subjectPath, 'default');
        
        updateTask(clientTaskId, { 
          id: serverJobId, // 使用后端返回的真实 jobId 更新
          status: 'processing',
          progress: 15,
          message: 'AI 正在生成中...'
        });
        
        toast.success('风格迁移任务已提交，正在后台处理...', {
          duration: 3000,
          position: 'bottom-right',
        });
        return serverJobId;
    } catch (error: any) {
        updateTask(clientTaskId, { status: 'failed', message: '提交失败', error: error.message || '未知错误' });
        toast.error('任务提交失败');
        throw error;
    }
  }, [addTask, updateTask]);

  /**
   * 取消任务
   */
  const handleCancelTask = useCallback(async (taskId: string) => {
    try {
      const success = await cancelTask(taskId);
      
      if (success) {
        updateTask(taskId, {
          status: 'canceled',
          message: '任务已取消',
          completedAt: new Date().toISOString() // Ensure cleanup logic sees it
        });
        toast.success('任务已取消');
      } else {
        toast.error('取消任务失败');
      }
    } catch (error) {
      console.error('取消任务失败:', error);
      toast.error('取消任务失败');
    }
  }, [updateTask]);

  /**
   * 重试失败的任务
   */
  const retryTask = useCallback(async (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    
    // 重置任务状态
    updateTask(taskId, {
      status: 'pending',
      progress: 0,
      message: '准备重试...',
      error: undefined,
      completedAt: undefined,
    });
    
    // 如果是价格更新任务，不需要调用后端 startScrapeTask，因为由前端 Worker 处理
    if (task.type === 'price_update') {
        toast.success('任务已重启');
        return;
    }

    // 重新提交
    try {
      await startScrapeTask(task.url, task.scopePrompt, undefined, task.type || 'import');
    } catch (error) {
      console.error('重试任务失败:', error);
      toast.error('重试失败');
    }
  }, [tasks, updateTask]);

  /**
   * 轮询活动任务的状态
   */
  useEffect(() => {
    // 依赖于 activeTaskCount (数量)，而不是 tasks 数组本身
    if (activeTaskCount === 0) {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
      return;
    }
    
    // 启动轮询
    const pollTasks = async () => {
      // 在函数内部获取最新状态，避免闭包陷阱和无限循环
      const currentTasks = useTaskStore.getState().tasks;
      const activeTasks = currentTasks.filter(t => t.status === 'pending' || t.status === 'processing');

      for (const task of activeTasks) {
        // 如果是临时任务（前端模拟），跳过轮询
        if (task.id.startsWith('temp_') || task.id.startsWith('ai_cover_')) {
             // Wait for the ID to be updated to the server one (unless the 'ai_cover_' one failed early)
             continue;
        }
        
        let status: Partial<ScrapeTask> | null = null;
        let result: any = null;

        if (task.type === 'ai_cover_generation') {
             // Handle AI Cover Task
             try {
                 const jobStatus = await checkCoverGenerationJob(task.id);
                 if (jobStatus.status === 'completed') {
                     status = { status: 'completed', progress: 100, message: '生成完成' };
                     result = jobStatus.result;
                 } else if (jobStatus.status === 'failed') {
                     status = { status: 'failed', message: '生成失败', error: jobStatus.error };
                 } else {
                     status = { status: 'processing', progress: 50, message: 'AI 正在生成中...' };
                 }
             } catch (e) {
                 console.warn(`Check job ${task.id} failed`, e);
             }
        } else if (task.type === 'style_transfer') {
             // Handle Style Transfer Task
             try {
                 const jobStatus = await checkStyleTransferJob(task.id);
                 if (jobStatus.status === 'completed') {
                     status = { status: 'completed', progress: 100, message: '风格迁移完成' };
                     result = jobStatus.result;
                 } else if (jobStatus.status === 'failed') {
                     status = { status: 'failed', message: '风格迁移失败', error: jobStatus.error };
                 } else {
                     status = { status: 'processing', progress: 50, message: 'AI 正在生成中...' };
                 }
             } catch (e) {
                 console.warn(`Check style transfer job ${task.id} failed`, e);
             }
        } else {
            // Handle Import/Scrape Task
            status = await fetchTaskStatus(task.id);
        }
        
        if (status) {
          updateTask(task.id, status);
          
          // 如果任务完成，获取结果
          if (status.status === 'completed') {
            try {
              if (!result && task.type !== 'ai_cover_generation' && task.type !== 'style_transfer') {
                  result = await fetchTaskResult(task.id);
              }
              
              // Normalize result structure
              if (task.type === 'ai_cover_generation' || task.type === 'style_transfer') {
                  // The result is likely the Coze raw result.
                  // We'll store it as is, App.tsx will parse it or we parse it here.
                  // Let's parse it here to store a clean "generatedImagePath"
                  let newCoverUrl = null;
                   // 1. Strict parsing based on Coze API documentation
                   if (result.processed_images && Array.isArray(result.processed_images) && result.processed_images.length > 0) {
                       const firstImage = result.processed_images[0];
                       if (firstImage.url) newCoverUrl = firstImage.url;
                   }
                   // 2. Fallback
                   if (!newCoverUrl) {
                        const findUrl = (obj: any): string | null => {
                            if (typeof obj === 'string' && (obj.startsWith('http') || obj.startsWith('https'))) return obj;
                            if (typeof obj === 'object' && obj !== null) {
                                if (obj.output && typeof obj.output === 'string' && (obj.output.startsWith('http') || obj.output.startsWith('https'))) return obj.output;
                                if (obj.data && typeof obj.data === 'string' && (obj.data.startsWith('http') || obj.data.startsWith('https'))) return obj.data;
                                for (const key in obj) {
                                    const found = findUrl(obj[key]);
                                    if (found) return found;
                                }
                            }
                            return null;
                        };
                        newCoverUrl = findUrl(result);
                   }
                   
                   if (newCoverUrl) {
                       updateTask(task.id, { result: { coverUrl: newCoverUrl }, generatedImagePath: newCoverUrl });
                   } else {
                       updateTask(task.id, { status: 'failed', message: '未能从返回结果中解析图片', error: '未找到图片' });
                       // prevent success toast below? No, status is already set to completed above.
                       // Actually we should override status if parsing failed
                       return; 
                   }
              } else {
                  updateTask(task.id, { result });
              }

              toast.success(`相册 '${task.albumName || '未命名'}' 的封面已生成并更新`, {
                duration: 5000,
                position: 'bottom-right',
              });
            } catch (error) {
              console.error('获取任务结果失败:', error);
            }
          }
        }
      }
    };
    
    // 立即执行一次
    pollTasks();
    
    // 设置定时轮询
    pollingIntervalRef.current = setInterval(pollTasks, POLL_INTERVAL);
    
    return () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
      }
    };
  }, [activeTaskCount, updateTask]);

  return {
    tasks,
    activeTasks: tasks.filter(t => t.status === 'pending' || t.status === 'processing'),
    activeTaskCount,
    submitTask,
    submitAICoverTask,
    submitStyleTransferTask,
    submitPriceUpdateTask,
    updateAlbumInTask,
    cancelTask: handleCancelTask,
    retryTask,
    updateTask,
    removeTask,
    clearCompletedTasks,
  };
}
