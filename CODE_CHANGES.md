# 代码变更对照表

本文档列出了"做同款"功能涉及的所有代码变更，方便您快速定位和集成。

---

## 📋 变更概览

| 文件 | 变更类型 | 说明 |
|------|----------|------|
| `supabase/functions/server/index.tsx` | 新增路由 | 添加风格迁移 API 路由 |
| `src/lib/api.ts` | 新增函数 | 添加风格迁移 API 调用函数 |
| `src/app/components/async_components/taskStore.ts` | 修改类型 | 添加 `style_transfer` 任务类型 |
| `src/app/components/async_components/useScrapeTasks.ts` | 新增方法 | 添加风格迁移任务管理 |
| `src/app/components/ModelDetail.tsx` | 修改组件 | 更新 Lightbox，添加做同款按钮 |
| `src/app/App.tsx` | 新增函数 | 添加风格迁移处理逻辑 |

---

## 1️⃣ 后端：server/index.tsx

### 位置
`supabase/functions/server/index.tsx`

### 变更内容
在现有路由之后添加两个新路由

### 代码插入位置
在 `check-coze-job` 路由之后，`return new Response` 之前

### 新增代码

```typescript
// ==================== 风格迁移路由 ====================

// 提交风格迁移任务
if (url.pathname === '/submit-style-transfer' && req.method === 'POST') {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser(token);

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    const { modelId, referenceImageUrl, subjectImageBase64 } = await req.json();

    if (!modelId || !referenceImageUrl || !subjectImageBase64) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    // 检查并扣除积分
    const cost = 10; // 默认消耗 10 积分
    const { data: userData, error: userError } = await supabaseClient
      .from('users')
      .select('credits')
      .eq('id', user.id)
      .single();

    if (userError || !userData || userData.credits < cost) {
      return new Response(JSON.stringify({ error: 'Insufficient credits' }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    // 扣除积分
    const { error: deductError } = await supabaseClient
      .from('users')
      .update({ credits: userData.credits - cost })
      .eq('id', user.id);

    if (deductError) {
      return new Response(JSON.stringify({ error: 'Failed to deduct credits' }), {
        status: 500,
        headers: corsHeaders,
      });
    }

    // 调用风格迁移 API
    const apiUrl = Deno.env.get('STYLE_TRANSFER_API_URL') || 'https://hbm3grff54.coze.site/run';
    const apiToken = Deno.env.get('STYLE_TRANSFER_API_TOKEN');

    const apiResponse = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reference_image: referenceImageUrl,
        subject_image: subjectImageBase64,
        prompt: '保持主体不变，按照参考图的光影、配色、拍摄角度、背景，生成图片',
        watermark: 'false',
      }),
    });

    if (!apiResponse.ok) {
      // 退款
      await supabaseClient
        .from('users')
        .update({ credits: userData.credits })
        .eq('id', user.id);

      return new Response(JSON.stringify({ error: 'Style transfer API failed' }), {
        status: 500,
        headers: corsHeaders,
      });
    }

    const apiResult = await apiResponse.json();

    if (apiResult.status !== 'completed' || !apiResult.result?.image_url) {
      // 退款
      await supabaseClient
        .from('users')
        .update({ credits: userData.credits })
        .eq('id', user.id);

      return new Response(JSON.stringify({ error: 'Style transfer incomplete' }), {
        status: 500,
        headers: corsHeaders,
      });
    }

    // 下载生成的图片
    const imageUrl = apiResult.result.image_url;
    const imageResponse = await fetch(imageUrl);
    const imageBlob = await imageResponse.blob();

    // 上传到 Supabase Storage
    const timestamp = Date.now();
    const fileName = `${modelId}_style_transfer_${timestamp}.jpg`;
    const { data: uploadData, error: uploadError } = await supabaseClient.storage
      .from('models')
      .upload(fileName, imageBlob, {
        contentType: 'image/jpeg',
        cacheControl: '3600',
      });

    if (uploadError) {
      // 退款
      await supabaseClient
        .from('users')
        .update({ credits: userData.credits })
        .eq('id', user.id);

      return new Response(JSON.stringify({ error: 'Failed to upload image' }), {
        status: 500,
        headers: corsHeaders,
      });
    }

    // 获取公共 URL
    const { data: { publicUrl } } = supabaseClient.storage
      .from('models')
      .getPublicUrl(fileName);

    // 更新机体相册
    const { data: modelData, error: modelError } = await supabaseClient
      .from('models')
      .select('gallery')
      .eq('id', modelId)
      .single();

    if (!modelError && modelData) {
      const newGallery = [
        { url: publicUrl, thumbnailUrl: publicUrl },
        ...(modelData.gallery || [])
      ];

      await supabaseClient
        .from('models')
        .update({ gallery: newGallery })
        .eq('id', modelId);
    }

    const jobId = `style_transfer_${timestamp}`;

    return new Response(JSON.stringify({ 
      jobId,
      status: 'completed',
      result: { imageUrl: publicUrl }
    }), {
      status: 200,
      headers: corsHeaders,
    });

  } catch (error) {
    console.error('Style transfer error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: corsHeaders,
    });
  }
}

// 查询风格迁移任务状态
if (url.pathname.startsWith('/check-style-transfer-job/') && req.method === 'GET') {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    const jobId = url.pathname.split('/').pop();

    // 由于任务是同步完成的，直接返回完成状态
    return new Response(JSON.stringify({ 
      status: 'completed'
    }), {
      status: 200,
      headers: corsHeaders,
    });

  } catch (error) {
    console.error('Check style transfer job error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: corsHeaders,
    });
  }
}
```

---

## 2️⃣ API 层：api.ts

### 位置
`src/lib/api.ts`

### 变更内容
在文件末尾添加两个新函数

### 新增代码

```typescript
// ==================== 风格迁移相关 ====================

/**
 * 提交风格迁移任务
 */
export async function submitStyleTransferJob(
  modelId: string,
  referenceImageUrl: string,
  subjectFile: File
): Promise<{ jobId: string; status: string; result?: any }> {
  // 将文件转换为 Base64
  const reader = new FileReader();
  const base64Promise = new Promise<string>((resolve, reject) => {
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(subjectFile);
  });

  const subjectImageBase64 = await base64Promise;

  const response = await fetch(`${EDGE_FUNCTION_URL}/submit-style-transfer`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${await getAccessToken()}`,
    },
    body: JSON.stringify({
      modelId,
      referenceImageUrl,
      subjectImageBase64,
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to submit style transfer job');
  }

  return response.json();
}

/**
 * 查询风格迁移任务状态
 */
export async function checkStyleTransferJob(jobId: string): Promise<{ status: string; result?: any }> {
  const response = await fetch(`${EDGE_FUNCTION_URL}/check-style-transfer-job/${jobId}`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${await getAccessToken()}`,
    },
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to check style transfer job');
  }

  return response.json();
}
```

---

## 3️⃣ 任务类型：taskStore.ts

### 位置
`src/app/components/async_components/taskStore.ts`

### 变更内容
修改 `TaskType` 类型定义

### 原代码

```typescript
export type TaskType = 'scrape' | 'cover_generation' | 'price_update';
```

### 新代码

```typescript
export type TaskType = 'scrape' | 'cover_generation' | 'price_update' | 'style_transfer';
```

---

## 4️⃣ 任务管理：useScrapeTasks.ts

### 位置
`src/app/components/async_components/useScrapeTasks.ts`

### 变更 1：导入新的 API 函数

在文件顶部的 import 语句中添加：

```typescript
import { 
  // ... 现有导入
  submitStyleTransferJob,
  checkStyleTransferJob
} from '../../../lib/api';
```

### 变更 2：添加 submitStyleTransferTask 方法

在 `submitPriceUpdateTask` 函数之后添加：

```typescript
  const submitStyleTransferTask = async (model: Model, referenceImageUrl: string, subjectFile: File) => {
    try {
      const result = await submitStyleTransferJob(model.id, referenceImageUrl, subjectFile);
      
      const newTask: Task = {
        id: result.jobId,
        type: 'style_transfer',
        status: 'pending',
        modelId: model.id,
        modelName: model.name,
        jobId: result.jobId,
        createdAt: Date.now(),
      };
      
      addTask(newTask);
      
      // 如果任务已完成，直接标记为完成
      if (result.status === 'completed') {
        setTimeout(() => {
          completeTask(result.jobId, result.result);
        }, 1000);
      }
    } catch (error) {
      console.error('Failed to submit style transfer task:', error);
      setToastMessage?.('风格迁移任务提交失败');
    }
  };
```

### 变更 3：在轮询逻辑中添加处理

在 `useEffect` 的轮询逻辑中，找到任务类型判断部分，添加：

```typescript
        } else if (task.type === 'style_transfer') {
          try {
            const result = await checkStyleTransferJob(task.jobId);
            if (result.status === 'completed') {
              completeTask(task.jobId, result.result);
            } else if (result.status === 'failed') {
              failTask(task.jobId, 'Style transfer failed');
            }
          } catch (error) {
            console.error('Failed to check style transfer job:', error);
          }
```

### 变更 4：在结果处理中添加处理

在 `useEffect` 的结果处理逻辑中，找到任务类型判断部分，添加：

```typescript
          } else if (task.type === 'style_transfer') {
            // 风格迁移任务完成，不需要调用 fetchTaskResult
            // 图片已在后端添加到相册
          }
```

### 变更 5：在 return 中添加方法

在函数的 return 语句中添加：

```typescript
  return {
    // ... 现有返回值
    submitStyleTransferTask,
  };
```

---

## 5️⃣ UI 组件：ModelDetail.tsx

### 位置
`src/app/components/ModelDetail.tsx`

### 变更 1：导入 Wand2 图标

在文件顶部的 import 语句中添加：

```typescript
import { X, Maximize2, Trash2, Lock, Wand2 } from 'lucide-react';
```

### 变更 2：更新 Lightbox 组件

找到 `Lightbox` 组件定义，替换为：

```typescript
function Lightbox({ src, onClose, onStyleTransfer, showStyleTransfer }: { 
  src: string; 
  onClose: () => void;
  onStyleTransfer?: () => void;
  showStyleTransfer?: boolean;
}) {
  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] bg-black/95 flex items-center justify-center p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <button className="absolute top-4 right-4 text-white hover:text-primary-accent p-2" onClick={onClose}>
        <X size={32} />
      </button>
      
      {/* 做同款按钮（仅移动端显示） */}
      {showStyleTransfer && onStyleTransfer && (
        <button 
          className="absolute bottom-8 left-1/2 -translate-x-1/2 md:hidden flex items-center gap-2 px-6 py-3 bg-primary-accent hover:bg-primary-accent-hover text-black font-bold font-['Orbitron'] text-sm transition-colors shadow-[0_0_20px_rgba(0,236,212,0.5)] rounded-none"
          onClick={(e) => {
            e.stopPropagation();
            onStyleTransfer();
          }}
        >
          <Wand2 size={18} />
          <span>做同款</span>
        </button>
      )}
      
      <LazyImage 
        src={src} 
        className="max-w-full max-h-full object-contain rounded-none shadow-[0_0_50px_rgba(6,182,212,0.2)]"
      />
    </motion.div>
  );
}
```

### 变更 3：添加 Props 类型

在 `ModelDetailProps` 接口中添加：

```typescript
interface ModelDetailProps {
  // ... 现有 props
  onStyleTransfer?: (referenceImageUrl: string, subjectFile: File) => void;
}
```

### 变更 4：添加组件内部状态

在 `ModelDetail` 组件函数内部，添加状态：

```typescript
  const [currentReferenceImage, setCurrentReferenceImage] = useState<string | null>(null);
  const styleTransferInputRef = useRef<HTMLInputElement>(null);
```

### 变更 5：添加处理函数

在组件内部添加：

```typescript
  const handleStyleTransferClick = (referenceImageUrl: string) => {
    if (!isLoggedIn) {
      setShowAuthPrompt(true);
      return;
    }
    
    setCurrentReferenceImage(referenceImageUrl);
    styleTransferInputRef.current?.click();
  };

  const handleStyleTransferFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && currentReferenceImage && onStyleTransfer) {
      await onStyleTransfer(currentReferenceImage, file);
      setCurrentReferenceImage(null);
    }
    if (styleTransferInputRef.current) {
      styleTransferInputRef.current.value = '';
    }
  };
```

### 变更 6：添加文件输入框

在组件 JSX 的 input 元素区域添加：

```typescript
      {/* 风格迁移文件输入框 */}
      <input
        ref={styleTransferInputRef}
        type="file"
        accept="image/*"
        onChange={handleStyleTransferFileChange}
        className="hidden"
      />
```

### 变更 7：移除缩略图上的做同款按钮

找到相册缩略图的 Overlay Actions 部分，移除 Wand2 按钮，只保留 Maximize2 和 Trash2：

```typescript
                             {/* Overlay Actions */}
                             <div className="absolute top-2 right-2 flex space-x-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button 
                                  onClick={(e) => {
                                     e.stopPropagation();
                                     setLightboxImage(fullSrc);
                                  }}
                                  className="p-1.5 bg-black/50 hover:bg-primary-accent text-white rounded-none backdrop-blur-sm transition-colors"
                                  title="放大"
                                >
                                   <Maximize2 size={14} />
                                </button>
                                {isActivated && (
                                  <button 
                                    onClick={(e) => {
                                       e.stopPropagation();
                                       onDeleteImage(fullSrc);
                                    }}
                                    className="p-1.5 bg-black/50 hover:bg-red-500 text-white rounded-none backdrop-blur-sm transition-colors"
                                    title="删除"
                                  >
                                     <Trash2 size={14} />
                                  </button>
                                )}
                             </div>
```

### 变更 8：更新 Lightbox 调用

找到 `<Lightbox>` 组件的调用，替换为：

```typescript
      <AnimatePresence>
        {lightboxImage && (
          <Lightbox 
            src={lightboxImage} 
            onClose={() => setLightboxImage(null)}
            onStyleTransfer={onStyleTransfer ? () => handleStyleTransferClick(lightboxImage) : undefined}
            showStyleTransfer={isLoggedIn && !!onStyleTransfer}
          />
        )}
      </AnimatePresence>
```

---

## 6️⃣ 应用层：App.tsx

### 位置
`src/app/App.tsx`

### 变更 1：从 useScrapeTasks 解构新方法

找到 `useScrapeTasks` 的调用，添加解构：

```typescript
  const { 
    // ... 现有解构
    submitStyleTransferTask 
  } = useScrapeTasks(setToastMessage);
```

### 变更 2：添加 handleStyleTransfer 函数

在 `handleUpload` 函数之前添加：

```typescript
  const handleStyleTransfer = async (referenceImageUrl: string, subjectFile: File) => {
    if (!selectedModel || !user) return;
    
    // 检查积分
    const cost = creditSettings?.ai_generation_costs?.['default'] || 10;
    if ((user.credits || 0) < cost) {
        setToastMessage(`积分不足。需要: ${cost}, 当前: ${user.credits || 0}`);
        return;
    }
    
    try {
       // 如果机体未激活，先激活机体
       let targetModel = selectedModel;
       
       if (!selectedModel.ownerId || selectedModel.ownerId !== user.id) {
           // 检查是否已经激活过该机体
           const alreadyActivated = models.some(m => m.ownerId === user.id && m.sourceId === selectedModel.id);
           
           if (alreadyActivated) {
               // 找到已激活的机体
               const activatedModel = models.find(m => m.ownerId === user.id && m.sourceId === selectedModel.id);
               if (activatedModel) {
                   targetModel = activatedModel;
                   setToastMessage("使用已激活的机体...");
               }
           } else {
               // 自动激活机体
               setToastMessage("正在激活机体...");
               
               let initialGallery: any[] = [];
               if (selectedModel.coverImage) {
                   const coverItem = selectedModel.gallery.find(item => {
                       const url = typeof item === 'string' ? item : item.url;
                       return url === selectedModel.coverImage;
                   });
                   if (coverItem) {
                       initialGallery = [coverItem];
                   }
               }
               
               const newModel: Model = {
                 ...selectedModel,
                 id: `${selectedModel.id}_${user.id}_${Date.now()}`,
                 ownerId: user.id,
                 sourceId: selectedModel.id,
                 status: 'lit',
                 gallery: initialGallery,
               };
               
               const newModels = [...models, newModel];
               setModels(newModels);
               await saveModel(newModel);
               
               targetModel = newModel;
               setSelectedModel(newModel);
               setToastMessage("机体已激活");
           }
       }
       
       // 提交风格迁移任务
       await submitStyleTransferTask(targetModel, referenceImageUrl, subjectFile);
       setToastMessage("风格迁移任务已提交");
    } catch (e) {
        console.error("Style transfer task submission failed", e);
        setToastMessage("任务提交失败");
    }
  };
```

### 变更 3：添加任务完成监听

找到现有的 `useEffect` 监听 `completedTasks`，在其中添加：

```typescript
  useEffect(() => {
    if (completedTasks.length > 0) {
      completedTasks.forEach(task => {
        // ... 现有处理
        
        if (task.type === 'style_transfer') {
          // 刷新机体数据
          loadModels();
          setToastMessage(`相册 ${task.modelName} 的风格迁移已完成`);
        }
      });
    }
  }, [completedTasks]);
```

### 变更 4：传递 onStyleTransfer 给 ModelDetail

找到 `<ModelDetail>` 组件的调用，添加 prop：

```typescript
        <ModelDetail
          model={selectedModel}
          // ... 现有 props
          onStyleTransfer={handleStyleTransfer}
        />
```

---

## ✅ 集成检查清单

完成以下检查确保集成正确：

- [ ] 后端路由已添加到 `server/index.tsx`
- [ ] 环境变量已配置（`STYLE_TRANSFER_API_URL`, `STYLE_TRANSFER_API_TOKEN`）
- [ ] API 函数已添加到 `api.ts`
- [ ] 任务类型已更新在 `taskStore.ts`
- [ ] 任务管理方法已添加到 `useScrapeTasks.ts`
- [ ] Lightbox 组件已更新在 `ModelDetail.tsx`
- [ ] 文件输入框已添加到 `ModelDetail.tsx`
- [ ] Props 已更新在 `ModelDetail.tsx`
- [ ] handleStyleTransfer 函数已添加到 `App.tsx`
- [ ] 任务完成监听已添加到 `App.tsx`
- [ ] onStyleTransfer 已传递给 ModelDetail
- [ ] 代码已编译无错误
- [ ] 功能已在移动端测试
- [ ] 功能已在桌面端测试（按钮隐藏）

---

## 🔍 快速搜索关键词

如果您需要在原项目中定位代码位置，可以使用以下关键词搜索：

- `check-coze-job` - 定位后端路由插入位置
- `submitPriceUpdateTask` - 定位任务管理方法插入位置
- `function Lightbox` - 定位 Lightbox 组件
- `const handleUpload` - 定位 App.tsx 中的函数插入位置
- `completedTasks.forEach` - 定位任务完成监听位置

---

## 📝 注意事项

1. **保持代码风格一致**: 确保新增代码的缩进、命名风格与现有代码一致
2. **测试环境变量**: 部署前确保环境变量已正确配置
3. **备份原代码**: 在修改前备份原文件，以便出错时恢复
4. **逐步集成**: 建议按照文件顺序逐步集成，每完成一个文件就测试一次
5. **检查依赖**: 确保所有导入的函数和组件都已正确引用

---

**最后更新**: 2025-01-28  
**版本**: 2.0
