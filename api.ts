import { projectId, publicAnonKey } from '/utils/supabase/info';
import { Model, UserProfile } from './types';
import { supabase } from './supabaseClient';

const BASE_URL = `https://${projectId}.supabase.co/functions/v1/make-server-e8e3ddc6`;

const headers = {
  'Content-Type': 'application/json',
  'Authorization': `Bearer ${publicAnonKey}`
};

export async function fetchModels(): Promise<Model[]> {
  const res = await fetch(`${BASE_URL}/models`, { headers });
  if (!res.ok) {
    console.error(`Fetch models failed: ${res.status} ${res.statusText}`);
    throw new Error('Failed to fetch models');
  }
  const data = await res.json();
  return data;
}

export async function fetchModel(id: string): Promise<Model> {
  const res = await fetch(`${BASE_URL}/models/${id}`, { headers });
  if (!res.ok) {
    throw new Error('Failed to fetch model');
  }
  return res.json();
}

export async function saveModels(models: Model[]): Promise<void> {
  const res = await fetch(`${BASE_URL}/models`, {
    method: 'POST',
    headers,
    body: JSON.stringify(models)
  });
  if (!res.ok) throw new Error('Failed to save models');
}

export async function saveModel(model: Model): Promise<void> {
  // Use PUT for update/create single
  const res = await fetch(`${BASE_URL}/models/${model.id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(model)
  });
  if (!res.ok) throw new Error('Failed to save model');
}

export async function deleteModel(id: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/models/${id}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to delete model');
}

export async function getUploadUrl(path: string): Promise<{ signedUrl: string, token: string, path: string }> {
  const res = await fetch(`${BASE_URL}/upload-intent`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path })
  });
  if (!res.ok) throw new Error('Failed to get upload url');
  return res.json();
}

export async function getImageUrl(path: string): Promise<string> {
  if (!path) return '';
  if (path.startsWith('http') || path.startsWith('figma:') || path.startsWith('data:') || path.startsWith('blob:')) return path;

  const res = await fetch(`${BASE_URL}/image-url`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path })
  });
  
  if (res.status === 404) {
    console.warn(`Image not found: ${path}`);
    return '';
  }

  if (!res.ok) throw new Error('Failed to get image url');
  const data = await res.json();
  return data.signedUrl || '';
}

export async function getImageUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths || paths.length === 0) return {};
  
  const res = await fetch(`${BASE_URL}/image-urls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ paths })
  });
  
  if (!res.ok) throw new Error('Failed to get image urls');
  return res.json();
}

export async function uploadImage(file: File): Promise<string> {
  // 1. Get signed upload URL
  const ext = file.name.split('.').pop();
  const path = `${Date.now()}-${Math.random().toString(36).substring(7)}.${ext}`;
  const { signedUrl, token } = await getUploadUrl(path);

  // 2. Upload to Supabase Storage using the signed URL
  // Note: The signed URL is for PUT
  const uploadRes = await fetch(signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type,
      // 'Authorization': `Bearer ${token}` // Usually not needed for signed URL, but depends on setup
    },
    body: file
  });

  if (!uploadRes.ok) {
     console.error("Upload failed", await uploadRes.text());
     throw new Error('Upload to storage failed');
  }

  // 3. Return the path (not the full URL, as that expires)
  return path;
}

export async function listAllStorageImages(): Promise<string[]> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/storage/list-all`, {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    }
  });

  if (!res.ok) throw new Error('Failed to list storage images');
  return res.json();
}

export async function deleteImageFiles(paths: string[]): Promise<void> {
  const validPaths = paths.filter(p => p && !p.startsWith('http') && !p.startsWith('figma:'));
  if (validPaths.length === 0) return;
  
  const res = await fetch(`${BASE_URL}/delete-image`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ paths: validPaths })
  });

  if (!res.ok) throw new Error('Failed to delete images');
}

export async function deleteImageFile(path: string): Promise<void> {
  if (!path || path.startsWith('http') || path.startsWith('figma:')) return;
  
  const res = await fetch(`${BASE_URL}/delete-image`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ path })
  });

  if (!res.ok) throw new Error('Failed to delete image');
}

// User Profile Management (KV Store)

export async function getUserProfile(userId: string): Promise<any> {
  const res = await fetch(`${BASE_URL}/kv/user:${encodeURIComponent(userId)}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Failed to fetch user profile');
  return res.json();
}

export async function saveUserProfile(profile: any): Promise<void> {
  const res = await fetch(`${BASE_URL}/kv/user:${encodeURIComponent(profile.id)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(profile)
  });
  if (!res.ok) throw new Error('Failed to save user profile');
}

export async function listAllUserProfiles(): Promise<UserProfile[]> {
  const res = await fetch(`${BASE_URL}/users/list`, { headers });
  if (!res.ok) throw new Error('Failed to list users');
  const data = await res.json();
  // kv.getByPrefix returns an array of values directly
  return data as UserProfile[];
}

export async function registerUser(email: string, password: string): Promise<any> {
  const res = await fetch(`${BASE_URL}/signup`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, password })
  });
  
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Registration failed');
  return data;
}

export async function createUserAdmin(data: { email: string, password: string, nickname?: string, role?: string, maxUploads?: number }): Promise<UserProfile> {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Session expired. Please log in again.");

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/users/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    },
    body: JSON.stringify(data)
  });

  if (!res.ok) {
      let errorMsg = `Creation failed with status ${res.status}`;
      try {
        const errorData = await res.json();
        if (errorData.error) errorMsg = errorData.error;
        else errorMsg += `: ${JSON.stringify(errorData)}`;
      } catch (e) {
         const text = await res.text();
         if (text) errorMsg += `: ${text}`;
      }
      throw new Error(errorMsg);
  }
  const responseData = await res.json();
  return responseData.user;
}

export async function deleteUser(userId: string): Promise<void> {
  // Ensure we have a valid session and force a check against the server
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Session expired. Please log in again.");

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/users/${userId}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    }
  });

  if (!res.ok) {
     let errorMsg = `Request failed with status ${res.status}`;
     try {
        const errorData = await res.json();
        if (errorData.error) errorMsg = errorData.error;
        else errorMsg += `: ${JSON.stringify(errorData)}`;
     } catch (e) {
        const text = await res.text();
        if (text) errorMsg += `: ${text}`;
     }
     throw new Error(errorMsg);
  }
}

export async function updateUserAdmin(userId: string, data: { email?: string, password?: string, nickname?: string, role?: string, maxUploads?: number }): Promise<UserProfile> {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Session expired. Please log in again.");

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/users/${userId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    },
    body: JSON.stringify(data)
  });

  if (!res.ok) {
      let errorMsg = `Update failed with status ${res.status}`;
      try {
        const errorData = await res.json();
        if (errorData.error) errorMsg = errorData.error;
        else errorMsg += `: ${JSON.stringify(errorData)}`;
      } catch (e) {
         const text = await res.text();
         if (text) errorMsg += `: ${text}`;
      }
      throw new Error(errorMsg);
  }
  const responseData = await res.json();
  return responseData.user;
}

export async function getSystemSettings(): Promise<any> {
  const res = await fetch(`${BASE_URL}/settings`, { headers });
  if (!res.ok) throw new Error('Failed to fetch system settings');
  return res.json();
}

export async function updateSystemSettings(settings: any): Promise<any> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/settings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    },
    body: JSON.stringify(settings)
  });

  if (!res.ok) {
      let errorMsg = `Settings update failed with status ${res.status}`;
      try {
        const errorData = await res.json();
        if (errorData.error) errorMsg = errorData.error;
        else errorMsg += `: ${JSON.stringify(errorData)}`;
      } catch (e) {
         const text = await res.text();
         if (text) errorMsg += `: ${text}`;
      }
      throw new Error(errorMsg);
  }
  const data = await res.json();
  return data.settings;
}

// --- Polling Logic for Coze Job ---

export async function submitCoverGenerationJob(path: string, jobType: string = 'default'): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  const authHeaders = { ...headers };
  if (session) {
      authHeaders['x-supabase-auth'] = `Bearer ${session.access_token}`;
  }

  const submitRes = await fetch(`${BASE_URL}/submit-coze-job`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ path, jobType })
  });

  if (!submitRes.ok) {
     const text = await submitRes.text();
     try {
         const json = JSON.parse(text);
         if (json.error) throw new Error(json.error);
     } catch (e) {
         // ignore
     }
     throw new Error(`Submission failed: ${text}`);
  }

  const { jobId } = await submitRes.json();
  return jobId;
}

export async function checkCoverGenerationJob(jobId: string): Promise<{ status: string, result?: any, error?: string }> {
  const checkRes = await fetch(`${BASE_URL}/check-coze-job/${jobId}`, { headers });
  if (!checkRes.ok) {
      throw new Error(`Check failed: ${checkRes.status}`);
  }
  return await checkRes.json();
}

export async function submitStyleTransferJob(referenceImagePath: string, subjectImagePath: string, jobType: string = 'default'): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  const authHeaders = { ...headers };
  if (session) {
      authHeaders['x-supabase-auth'] = `Bearer ${session.access_token}`;
  }

  const submitRes = await fetch(`${BASE_URL}/submit-style-transfer`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ referenceImagePath, subjectImagePath, jobType })
  });

  if (!submitRes.ok) {
     const text = await submitRes.text();
     try {
         const json = JSON.parse(text);
         if (json.error) throw new Error(json.error);
     } catch (e) {
         // ignore
     }
     throw new Error(`Style transfer submission failed: ${text}`);
  }

  const { jobId } = await submitRes.json();
  return jobId;
}

export async function checkStyleTransferJob(jobId: string): Promise<{ status: string, result?: any, error?: string }> {
  // 复用 check-coze-job 路由，因为任务存储在同一个 KV store 中
  const checkRes = await fetch(`${BASE_URL}/check-coze-job/${jobId}`, { headers });
  if (!checkRes.ok) {
      throw new Error(`Check failed: ${checkRes.status}`);
  }
  return await checkRes.json();
}

export async function processCoverImage(path: string, jobType: string = 'default'): Promise<any> {
  // Legacy wrapper for blocking calls
  const jobId = await submitCoverGenerationJob(path, jobType);
  console.log(`Job submitted: ${jobId}, starting poll...`);

  // Max wait time: 2 minutes (120s)
  const maxAttempts = 60; 
  let attempts = 0;

  while (attempts < maxAttempts) {
      await new Promise(r => setTimeout(r, 2000));
      attempts++;

      try {
          const data = await checkCoverGenerationJob(jobId);
          
          if (data.status === 'completed') {
              return data.result;
          }
          
          if (data.status === 'failed') {
              throw new Error(data.error || "Coze processing failed");
          }
      } catch (e) {
          // Retry on network blips, but throw on logic errors if they propagate
          console.warn("Polling check failed", e);
      }
  }

  throw new Error("Processing timed out (client-side polling limit reached)");
}

// Credit System API

export async function getCreditSettings(): Promise<any> {
  const res = await fetch(`${BASE_URL}/settings/credits`, { headers });
  if (!res.ok) throw new Error('Failed to fetch credit settings');
  return res.json();
}

export async function updateCreditSettings(settings: any): Promise<any> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/settings/credits`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    },
    body: JSON.stringify(settings)
  });

  if (!res.ok) throw new Error('Failed to update credit settings');
  return res.json();
}

export async function getCreditHistory(userId: string): Promise<any[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const authHeaders = { ...headers };
  if (session) {
      authHeaders['x-supabase-auth'] = `Bearer ${session.access_token}`;
  }

  const res = await fetch(`${BASE_URL}/credits/history/${userId}`, { headers: authHeaders });
  if (!res.ok) throw new Error('Failed to fetch credit history');
  return res.json();
}

export async function createCreditTransaction(data: { userId: string, amount: number, type: 'earn'|'spend', reason: string }): Promise<any> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No active session");

  const res = await fetch(`${BASE_URL}/credits/transaction`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${publicAnonKey}`,
      'x-supabase-auth': `Bearer ${session.access_token}`
    },
    body: JSON.stringify(data)
  });

  if (!res.ok) throw new Error('Failed to create transaction');
  return res.json();
}
