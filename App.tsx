import React, { useState, useEffect } from 'react';
import { LoadingScreen } from './components/LoadingScreen';
import { Header } from './components/Header';
import { ModelList } from './components/ModelList';
import { ModelDetail } from './components/ModelDetail';
import { AlbumManager } from './components/AlbumManager/index';
import { AuthDialog } from './components/AuthDialog';
import { MOCK_MODELS } from '../lib/data';
import { Model, UserProfile } from '../lib/types';
import { AnimatePresence } from 'motion/react';
import { fetchModels, saveModels, saveModel, deleteModel, uploadImage, deleteImageFile, getUserProfile, getImageUrl, getImageUrls, getCreditSettings, saveUserProfile } from '../lib/api';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from './components/ui/dialog';
import { Button } from './components/ui/button';
import { urlCache } from '../hooks/useImageResolver';
import { supabase } from '../lib/supabaseClient';
import '../styles/fonts.css';
import '../i18n';
import imageCompression from 'browser-image-compression';
import { Toaster } from 'sonner';
import { Toaster as HotToaster } from 'react-hot-toast';
import { TaskProgressIndicator } from './components/async_components/TaskProgressIndicator';
import { useScrapeTasks } from './components/async_components/useScrapeTasks';

// @ts-ignore
import bgImage from 'figma:asset/259dcb90521ee80f3ca52746f0e8d6149258b8d0.png';

// Simple toast notification
function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  React.useEffect(() => {
    const timer = setTimeout(onClose, 3000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div className="fixed bottom-8 right-8 bg-primary-accent text-black px-6 py-3 font-bold font-['Orbitron'] rounded-none shadow-[0_0_20px_rgba(6,182,212,0.5)] z-[200] animate-bounce">
      {message}
    </div>
  );
}

export default function App() {
  const [models, setModels] = useState<Model[]>([]);
  const [selectedModel, setSelectedModel] = useState<Model | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [view, setView] = useState<'home' | 'manager'>('home');
  
  // Auth State
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [creditSettings, setCreditSettings] = useState<any>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingAction, setPendingAction] = useState<'update_cover' | 'activate_scan' | null>(null);

  const [viewMode, setViewMode] = useState<'hangar' | 'market'>('hangar');

  const { submitAICoverTask, submitStyleTransferTask, tasks } = useScrapeTasks();

  const isUpdatingCover = React.useMemo(() => {
     if (!selectedModel) return false;
     return tasks.some(t => t.albumId === selectedModel.id && t.type === 'ai_cover_generation' && t.status === 'pending');
  }, [tasks, selectedModel]);

  // Watch for completed AI Cover tasks and update models
  useEffect(() => {
    const completedAiTasks = tasks.filter(t => t.type === 'ai_cover_generation' && t.status === 'completed' && t.result?.coverUrl);
    
    if (completedAiTasks.length > 0) {
        let hasChanges = false;
        const nextModels = models.map(model => {
            const task = completedAiTasks.find(t => t.albumId === model.id);
            // Check if the model is already updated
            if (task && task.result?.coverUrl && model.coverImage !== task.result.coverUrl) {
                hasChanges = true;
                return { ...model, coverImage: task.result.coverUrl };
            }
            return model;
        });
        
        if (hasChanges) {
            setModels(nextModels);

            // Determine which models actually changed to save them
            nextModels.forEach(nm => {
                const old = models.find(om => om.id === nm.id);
                if (old && old.coverImage !== nm.coverImage) {
                      saveModel(nm).catch(e => console.error("Auto-save failed", e));
                }
            });
            // Removed automatic profile refresh to prevent loops
        }
    }
  }, [tasks, models]);

  // Watch for completed Style Transfer tasks and add to gallery
  useEffect(() => {
    const completedStyleTransferTasks = tasks.filter(t => t.type === 'style_transfer' && t.status === 'completed' && t.result?.coverUrl);
    
    if (completedStyleTransferTasks.length > 0) {
        let hasChanges = false;
        const nextModels = models.map(model => {
            const task = completedStyleTransferTasks.find(t => t.albumId === model.id);
            if (task && task.result?.coverUrl) {
                // 检查是否已经添加到相册
                const alreadyExists = model.gallery.some(item => {
                    const url = typeof item === 'string' ? item : item.url;
                    return url === task.result.coverUrl;
                });
                
                if (!alreadyExists) {
                    hasChanges = true;
                    const newGalleryItem = {
                        url: task.result.coverUrl,
                        thumbnailUrl: task.result.coverUrl // 使用同一图片作为缩略图
                    };
                    return { 
                        ...model, 
                        gallery: [newGalleryItem, ...model.gallery]
                    };
                }
            }
            return model;
        });
        
        if (hasChanges) {
            setModels(nextModels);
            
            // Save changed models
            nextModels.forEach(nm => {
                const old = models.find(om => om.id === nm.id);
                if (old && old.gallery.length !== nm.gallery.length) {
                    saveModel(nm).catch(e => console.error("Auto-save failed", e));
                }
            });
        }
    }
  }, [tasks, models]);

  // Filter models based on ownership and view mode
  const visibleModels = React.useMemo(() => {
    // Calculate which system templates are already activated by this user
    const activatedSourceIds = new Set(
      models
        .filter(m => m.ownerId === user?.id && m.sourceId)
        .map(m => m.sourceId)
    );

    // Map over models to inject the correct status for display
    return models.map(m => {
      // If it's a user instance, it's always lit
      if (m.ownerId) {
        return { ...m, status: 'lit' as const };
      }
      // If it's a system template (no ownerId)
      // Check if user has activated it (exists in activatedSourceIds)
      if (activatedSourceIds.has(m.id)) {
        return { ...m, status: 'lit' as const };
      }
      // Otherwise it's unlit
      return { ...m, status: 'unlit' as const };
    });
  }, [models, user]);

  // Close detail view if the selected model is no longer visible (e.g. after logout or view switch)
  useEffect(() => {
    // If in Hangar mode, model must have ownerId
    // If in Market mode, model must NOT have ownerId
    if (!selectedModel) return;

    if (viewMode === 'hangar') {
        if (!selectedModel.ownerId || (user && selectedModel.ownerId !== user.id)) {
            setSelectedModel(null);
        }
    } else {
        if (selectedModel.ownerId) {
            setSelectedModel(null);
        }
    }
  }, [user, selectedModel, viewMode]);

  useEffect(() => {
    loadModels();
    
    // Check initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        fetchUserProfile(session.user.id);
      }
    });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        fetchUserProfile(session.user.id);
      } else {
        setUser(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    getCreditSettings().then(setCreditSettings).catch(console.error);
  }, []);

  async function fetchUserProfile(userId: string, retryCount = 0) {
    try {
      const profile = await getUserProfile(userId);
      if (profile) {
        setUser(profile);
      } else {
        // Profile doesn't exist, create a default one
        console.log('User profile not found, creating default profile...');
        const { data: { user: authUser } } = await supabase.auth.getUser();
        const defaultProfile: UserProfile = {
          id: userId,
          email: authUser?.email || '',
          username: authUser?.email?.split('@')[0] || 'User',
          credits: 100, // Default credits for new users
          createdAt: Date.now()
        };
        await saveUserProfile(defaultProfile);
        setUser(defaultProfile);
      }
    } catch (e) {
      console.error(`Failed to load user profile (attempt ${retryCount + 1})`, e);
      // If it's a network error and we have retries left
      if (retryCount < 2) {
        setTimeout(() => fetchUserProfile(userId, retryCount + 1), 1000 * (retryCount + 1));
      } else {
        // After max retries, create a minimal local profile to allow the app to work
        console.warn('Max retries reached, creating minimal local profile');
        const { data: { user: authUser } } = await supabase.auth.getUser();
        setUser({
          id: userId,
          email: authUser?.email || '',
          username: authUser?.email?.split('@')[0] || 'User',
          credits: 0,
          createdAt: Date.now()
        });
      }
    }
  }

  async function loadModels() {
    try {
      setLoadingProgress(10);
      let data = await fetchModels();
      // Check for auto-seed flag (defaults to false in production if not set)
      const enableAutoSeed = import.meta.env.VITE_ENABLE_AUTO_SEED === 'true';

      if (!data || data.length === 0) {
        if (enableAutoSeed) {
            console.log("No data found, seeding mock data...");
            try {
              await saveModels(MOCK_MODELS);
            } catch (seedError) {
              console.warn("Failed to seed mock data (using local mocks):", seedError);
            }
            data = MOCK_MODELS;
        } else {
            // Production: Start empty if DB is empty
            data = [];
        }
      }
      
      setLoadingProgress(30);

      // Restore System Templates if missing (e.g. if DB only has user instances)
      // Only do this if auto-seed is enabled, otherwise rely on migrations/seed script
      const hasSystemModels = data.some(m => !m.ownerId);
      if (!hasSystemModels && enableAutoSeed) {
          // Filter out any potential ID conflicts (though unlikely as System IDs are '1','2'...)
          const existingIds = new Set(data.map(m => m.id));
          const missingTemplates = MOCK_MODELS.filter(m => !existingIds.has(m.id));
          
          if (missingTemplates.length > 0) {
             console.log("Restoring missing system templates...");
             data = [...missingTemplates, ...data];
             // We don't auto-save here to avoid spamming the DB on every load, 
             // but effectively we are using MOCK_MODELS as the hardcoded catalog if DB lacks it.
          }
      }

      // Extract images for batch resolution
      const allImages = new Set<string>();
      if (data) {
          data.forEach(m => {
              if (m.coverImage) allImages.add(m.coverImage);
          });
      }
      const allImagesArray = Array.from(allImages);
      
      const isRawPath = (p: string) => !p.startsWith('http') && !p.startsWith('figma:') && !p.startsWith('data:') && !p.startsWith('blob:');

      const pathsToResolve = allImagesArray.filter(p => !urlCache.has(p) && isRawPath(p));
      if (pathsToResolve.length > 0) {
        try {
            const resolvedUrls = await getImageUrls(pathsToResolve);
            Object.entries(resolvedUrls).forEach(([path, url]) => {
                urlCache.set(path, url);
            });
        } catch (e) {
            console.warn("Failed to batch resolve images", e);
        }
      }

      setModels(data);
      setLoadingProgress(100);
      // await new Promise(resolve => setTimeout(resolve, 200)); // 减少延迟

    } catch (e) {
      console.error("Failed to load models:", e);
      
      // Check if it's a network error
      const isNetworkError = e instanceof TypeError && e.message.includes('fetch');
      
      if (isNetworkError) {
        console.warn("Backend server is not accessible. Using offline mode with mock data.");
        setToastMessage("后端服务器未启动 // 使用离线模式");
      } else {
        setToastMessage("连接错误：离线模式");
      }
      
      // Check for auto-seed flag
      const enableAutoSeed = import.meta.env.VITE_ENABLE_AUTO_SEED === 'true';
      
      // Only use mock fallback if enabled
      if (enableAutoSeed) {
          const sanitizedMock = MOCK_MODELS; // Keep raw mock
          setModels(sanitizedMock); // Fallback
      } else {
          setModels([]);
      }
      setLoadingProgress(100);
    } finally {
      setIsLoading(false);
    }
  }

  const handleSelectModel = (model: Model) => {
    setSelectedModel(model);
  };

  const handleBack = () => {
    setSelectedModel(null);
  };

  const handleManageClick = () => {
    if (!user) {
      setIsAuthOpen(true);
      setToastMessage("需进行身份验证");
    } else {
      setView('manager');
    }
  };

  const handleActivate = async () => {
    if (!selectedModel || !user) return;

    // Check if already activated
    // If selectedModel is a System Template, check if user has an instance with sourceId === selectedModel.id
    const alreadyActivated = models.some(m => m.ownerId === user.id && m.sourceId === selectedModel.id);
    
    if (alreadyActivated) {
        setToastMessage("错误：该机体已在出击机库中");
        return;
    }

    try {
      setToastMessage("正在初始化神经链接...");

      // Attempt to find the full gallery item object for the cover image
      // This is crucial because it contains the thumbnailUrl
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
        id: crypto.randomUUID(), // New Instance ID
        ownerId: user.id,
        sourceId: selectedModel.id, // Link to original template
        gallery: initialGallery, // Start with inherited cover image (including thumbnail metadata)
        status: 'lit', // Activated instances are Lit
        createdAt: Date.now()
      };

      const newModels = [...models, newModel];
      setModels(newModels);
      setSelectedModel(newModel); // Switch to the new instance
      
      await saveModel(newModel);
      setToastMessage("机体激活完成 // 已添加至出击机库");
      
      // OPTIONAL: Switch to Hangar view to show the new model?
      // Or just let the user know. 
      // User requirement: "Activated albums are added to Hangar"
      // Let's switch view to Hangar so they see it immediately (and can upload)
      setViewMode('hangar');

    } catch (e) {
      console.error(e);
      setToastMessage("激活失败");
    }
  };

  const executeActivateAndScan = async (file: File) => {
      // Reuse logic from handleActivate but include scanning
      if (!selectedModel || !user) return;
      
      try {
          // 1. Activate Logic
          const alreadyActivated = models.some(m => m.ownerId === user.id && m.sourceId === selectedModel.id);
          if (alreadyActivated) {
              setToastMessage("错误：该机体已在出击机库中");
              return;
          }

          setToastMessage("正在初始化神经链接...");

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
            id: crypto.randomUUID(), 
            ownerId: user.id,
            sourceId: selectedModel.id, 
            gallery: initialGallery, 
            status: 'lit', 
            createdAt: Date.now()
          };

          const newModels = [...models, newModel];
          setModels(newModels);
          
          // 2. Switch to new instance
          setSelectedModel(newModel);
          await saveModel(newModel);
          
          // 3. Trigger Scan immediately
           try {
               await submitAICoverTask(newModel, file);
               // Do NOT close detail
               setToastMessage("已提交扫描任务");
           } catch (e) {
               console.error("Task submission failed", e);
           }

          // Switch View to Hangar
          setViewMode('hangar');

      } catch (e) {
          console.error(e);
          setToastMessage("激活失败");
      }
  };

  const handleActivateAndScan = (file: File) => {
      if (!selectedModel || !user) return;

      const cost = creditSettings?.ai_generation_costs?.['default'] || 10;
      if ((user.credits || 0) < cost) {
          setToastMessage(`积分不足。需要: ${cost}, 当前: ${user.credits || 0}`);
          return;
      }
      
      setPendingFile(file);
      setPendingAction('activate_scan');
      setIsConfirmOpen(true);
  };

  const handleDeactivate = async () => {
    if (!selectedModel || !selectedModel.ownerId) return; // Can't deactivate system models directly here

    try {
       setToastMessage("正在断连接...");
       // Delete user model
       const newModels = models.filter(m => m.id !== selectedModel.id);
       setModels(newModels);

       await deleteModel(selectedModel.id);
       
       // Switch back to Market view to show the unactivated state?
       // The System Model should exist in Market view.
       setViewMode('market');
       setSelectedModel(null); // Close detail

       setToastMessage("机体重置 // 连接断开");
    } catch (e) {
       console.error(e);
       setToastMessage("操作失败");
    }
  };

  const handleConfirmGeneration = () => {
    if (pendingFile) {
        setIsConfirmOpen(false);
        if (pendingAction === 'activate_scan') {
             executeActivateAndScan(pendingFile);
        } else {
             executeCoverUpdate(pendingFile);
        }
        setPendingFile(null);
        setPendingAction(null);
    }
  };

  const handleUpdateCover = (file: File) => {
    if (!user) {
        setIsAuthOpen(true);
        setToastMessage("需进行身份验证");
        return;
    }
    const cost = creditSettings?.ai_generation_costs?.['default'] || 10;
    if ((user.credits || 0) < cost) {
        setToastMessage(`积分不足。需要: ${cost}, 当前: ${user.credits || 0}`);
        return;
    }
    setPendingFile(file);
    setPendingAction('update_cover');
    setIsConfirmOpen(true);
  };

  const executeCoverUpdate = async (file: File) => {
    if (!selectedModel) return;
    
    try {
       // Submit Async Task
       await submitAICoverTask(selectedModel, file);
       
       // Close detail view immediately
       setSelectedModel(null);
       
    } catch (e) {
        console.error("Task submission failed", e);
        // Error toast is handled in hook
    }
  };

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

  const handleUpload = async (file: File) => {
    if (!selectedModel) return;

    try {
      setToastMessage("正在压缩数据...");
      
      // 1. Prepare Main Image (Large)
      const optionsMain = {
        maxSizeMB: 1,
        maxWidthOrHeight: 1920,
        useWebWorker: true
      };
      const compressedFileMain = await imageCompression(file, optionsMain);

      // 2. Prepare Thumbnail (Small)
      const optionsThumb = {
        maxSizeMB: 0.1, // very small
        maxWidthOrHeight: 300,
        fileType: 'image/webp',
        useWebWorker: true
      };
      // We can compress the already compressed file or original file
      // Compressing original is safer
      const compressedFileThumb = await imageCompression(file, optionsThumb);
      
      setToastMessage("正在上传数据包...");
      
      // Upload Both
      // We can do this in parallel
      const [pathMain, pathThumb] = await Promise.all([
        uploadImage(compressedFileMain),
        uploadImage(compressedFileThumb)
      ]);
      
      const newGalleryItem = {
        url: pathMain,
        thumbnailUrl: pathThumb
      };

      const updatedModel: Model = { 
        ...selectedModel, 
        status: 'lit',
        // Only set cover image if it doesn't exist. 
        // Note: For User Models, coverImage might be inherited from System Model initially.
        // We probably want user uploads to become cover if they are the first user upload.
        // But if coverImage is already set (from system), maybe we shouldn't overwrite it automatically?
        // Prompt says "Admin uploads default image...".
        // Let's say: If User Model has no gallery, this is the first image.
        // If User Model's cover image is same as System Model's, maybe update it?
        // Simpler: Just append to gallery. Let user change cover manually later if we add that feature.
        // For now, adhere to existing logic: coverImage = coverImage || path.
        coverImage: selectedModel.coverImage || pathMain,
        gallery: [newGalleryItem, ...selectedModel.gallery]
      };

      // Optimistic update
      const newModels = models.map(m => m.id === selectedModel.id ? updatedModel : m);
      setModels(newModels);
      setSelectedModel(updatedModel);
      
      // Save to DB
      await saveModel(updatedModel);
      
      setToastMessage("机体已激活 // 同步完成");
    } catch (e) {
      console.error(e);
      setToastMessage("上传失败 // 传输错误");
    }
  };

  const handleDeleteImage = async (path: string) => {
    if (!selectedModel) return;

    try {
      setToastMessage("正在移除数据...");
      
      // Find the gallery item matching the path (url)
      const itemToDelete = selectedModel.gallery.find(item => {
        if (typeof item === 'string') return item === path;
        return item.url === path;
      });

      if (!itemToDelete) return; // Should not happen

      // Remove from server (if applicable)
      // Check if it's a server path (not absolute URL)
      // We check the path passed (which is the main URL)
      if (!path.startsWith('http') && !path.startsWith('figma:')) {
         await deleteImageFile(path);
      }
      
      // If it's an object, also delete thumbnail
      if (typeof itemToDelete !== 'string' && itemToDelete.thumbnailUrl) {
         if (!itemToDelete.thumbnailUrl.startsWith('http') && !itemToDelete.thumbnailUrl.startsWith('figma:')) {
             // Delete thumb silently, don't block
             deleteImageFile(itemToDelete.thumbnailUrl).catch(console.error);
         }
      }
      
      // Filter out from gallery
      const newGallery = selectedModel.gallery.filter(item => {
         const url = typeof item === 'string' ? item : item.url;
         return url !== path;
      });

      // If cover image was deleted, pick the first one from new gallery, or undefined
      // We check if selectedModel.coverImage matches the deleted path
      let newCover = selectedModel.coverImage;
      if (selectedModel.coverImage === path) {
         // Pick new cover from first item in newGallery
         const firstItem = newGallery[0];
         newCover = firstItem ? (typeof firstItem === 'string' ? firstItem : firstItem.url) : undefined;
      }

      // Status remains 'lit' for user instances regardless of image count
      const newStatus = !!selectedModel.ownerId ? 'lit' : 'unlit';

      const updatedModel: Model = {
        ...selectedModel,
        status: newStatus,
        coverImage: newCover,
        gallery: newGallery
      };

      const newModels = models.map(m => m.id === selectedModel.id ? updatedModel : m);
      setModels(newModels);
      setSelectedModel(updatedModel);
      
      await saveModel(updatedModel);
      setToastMessage("数据已清除");
    } catch (e) {
      console.error(e);
      setToastMessage("删除失败");
    }
  };

  const handleSaveAlbum = async (updatedModel: Model) => {
    // If non-admin, enforce ownership. If admin, allow System Templates (undefined ownerId).
    const finalOwnerId = user?.role !== 'admin' 
      ? (updatedModel.ownerId || user?.id)
      : updatedModel.ownerId;

    const modelToSave = {
      ...updatedModel,
      ownerId: finalOwnerId
    };

    const existingIndex = models.findIndex(m => m.id === modelToSave.id);
    let newModels;
    if (existingIndex >= 0) {
      newModels = models.map(m => m.id === modelToSave.id ? modelToSave : m);
    } else {
      newModels = [...models, modelToSave];
    }
    
    setModels(newModels);
    await saveModel(modelToSave);
    setToastMessage("相册数据库已更新");
  };

  const handleBatchSave = async (newModels: Model[]) => {
    // If Admin, import as System Templates (ownerId: undefined)
    // If User, import as their own albums
    const finalModels = newModels.map(m => ({ 
      ...m, 
      ownerId: user?.role === 'admin' ? undefined : user?.id 
    }));
    
    const updatedModels = [...models, ...finalModels];
    setModels(updatedModels);
    await saveModels(updatedModels);
    setToastMessage(`已导入 ${newModels.length} 台机体`);
  };

  const handleBatchUpdate = async (updatedModelsList: Model[]) => {
    const updatedIds = new Set(updatedModelsList.map(m => m.id));
    const newModelsState = models.map(m => updatedIds.has(m.id) ? updatedModelsList.find(u => u.id === m.id)! : m);
    
    setModels(newModelsState);
    await saveModels(newModelsState);
    setToastMessage("数批量更新完成");
  };

  const handleDeleteAlbum = async (id: string) => {
    const newModels = models.filter(m => m.id !== id);
    setModels(newModels);
    await deleteModel(id);
    setToastMessage("相册已删除");
  };

  if (isLoading) {
    return <LoadingScreen progress={loadingProgress} />;
  }

  // Filter models for Manager View
  // If Admin: See ALL
  // If User: See OWN
  const managerModels = user?.role === 'admin' 
    ? models 
    : models.filter(m => m.ownerId === user?.id || !m.ownerId); // Show owned OR orphaned (legacy) models for now? 
    // Actually, prompt says "browse self uploaded". Legacy models should probably be considered "System" or "Admin".
    // But to not break the experience for the first user, let's assume !ownerId are visible to everyone or maybe just let them claim them?
    // Let's stick to strict: Admin sees all. User sees own.
    // If user is just 'user', they see ONLY (m.ownerId === user.id).
    // What about the MOCK data? They have no ownerId.
    // Let's let anyone edit legacy (no ownerId) data for this transition period, OR assign them to Admin.
    // I'll make legacy data editable by anyone for now to prevent empty manager.
    
  const filteredManagerModels = user?.role === 'admin' 
     ? models 
     : models.filter(m => m.ownerId === user?.id || !m.ownerId);

  return (
    <div className="bg-[#0c0f12] h-screen w-full relative font-sans selection:bg-primary-accent/30 selection:text-primary-accent overflow-hidden text-zinc-100">
       {/* Background */}
       <div className="absolute inset-0 z-0">
          <img src={bgImage} alt="" className="w-full h-full object-cover opacity-60" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/80 pointer-events-none" />
       </div>

       {/* Main Content */}
       <div className="relative z-10 flex flex-col h-full">
          <Header 
            user={user}
            onSearch={setSearchQuery} 
            onMenuClick={() => setToastMessage("系统访问受限")} 
            onManageClick={handleManageClick}
            onLoginClick={() => setIsAuthOpen(true)}
            onLogoutClick={() => {
              supabase.auth.signOut();
              setUser(null);
              setView('home');
              setToastMessage("系统登出完成");
            }}
          />

          {view === 'manager' && user ? (
            <AlbumManager
               user={user}
               onBack={() => setView('home')}
               models={filteredManagerModels}
               onSave={handleSaveAlbum}
               onBatchSave={handleBatchSave}
               onBatchUpdate={handleBatchUpdate}
               onDelete={handleDeleteAlbum}
               onRefresh={loadModels}
            />
          ) : (
            <>
              <ModelList 
                 models={visibleModels} 
                 onSelectModel={handleSelectModel} 
                 searchQuery={searchQuery}
                 activeTab={viewMode}
                 onTabChange={setViewMode}
                 user={user}
              />

              <AnimatePresence>
                {selectedModel && (
                   <ModelDetail 
                      model={selectedModel} 
                      onBack={handleBack} 
                      onUpload={handleUpload}
                      onUpdateCover={handleUpdateCover}
                      onDeleteImage={handleDeleteImage}
                      onStyleTransfer={handleStyleTransfer}
                      isLoggedIn={!!user}
                      onLoginRequest={() => setIsAuthOpen(true)}
                      isActivated={!!selectedModel.ownerId && selectedModel.ownerId === user?.id}
                      onActivate={handleActivate}
                      onActivateAndScan={handleActivateAndScan}
                      onDeactivate={handleDeactivate}
                      isUpdatingCover={isUpdatingCover}
                   />
                )}
              </AnimatePresence>
            </>
          )}
       </div>
       
       <AuthDialog 
         open={isAuthOpen} 
         onOpenChange={setIsAuthOpen}
         onSuccess={() => setToastMessage("身份验证通过")}
       />

       {toastMessage && (
         <Toast message={toastMessage} onClose={() => setToastMessage(null)} />
       )}
       <Toaster position="bottom-right" theme="dark" />
       {/* Desktop Task Indicator */}
       <div className="hidden md:block">
          <TaskProgressIndicator />
       </div>
       
       <HotToaster position="bottom-right" />

       <Dialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
         <DialogContent className="bg-zinc-950 border-zinc-800 text-zinc-100 font-['Orbitron']">
           <DialogHeader>
             <DialogTitle className="text-primary-accent">确认积分消耗</DialogTitle>
             <DialogDescription className="text-zinc-400">
               即将进行 AI 视觉重构,这将消耗您的积分。
             </DialogDescription>
           </DialogHeader>
           <div className="py-4 space-y-2">
             <div className="flex justify-between text-sm">
               <span className="text-zinc-500">当前余额</span>
               <span className="text-zinc-300 font-mono">{user?.credits || 0}</span>
             </div>
             <div className="flex justify-between text-sm">
               <span className="text-zinc-500">预计消耗</span>
               <span className="text-primary-accent font-mono">-{creditSettings?.ai_generation_costs?.['default'] || 10}</span>
             </div>
             <div className="h-px bg-zinc-800 my-2" />
             <div className="flex justify-between text-sm font-bold">
               <span className="text-zinc-300">剩余余额</span>
               <span className="text-white font-mono">
                 {(user?.credits || 0) - (creditSettings?.ai_generation_costs?.['default'] || 10)}
               </span>
             </div>
           </div>
           <DialogFooter>
             <Button variant="ghost" onClick={() => setIsConfirmOpen(false)} className="text-zinc-500 hover:text-white">取消</Button>
             <Button onClick={handleConfirmGeneration} className="bg-primary-accent text-black hover:bg-primary-accent-hover">确认执行</Button>
           </DialogFooter>
         </DialogContent>
       </Dialog>
    </div>
  );
}