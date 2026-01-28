import React, { useState, useEffect } from 'react';
import { Model } from '../../lib/types';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, Upload, Database, Trash2, X, Maximize2, Lock, Wand2 } from 'lucide-react';
import { clsx } from 'clsx';
import { ResolvedImage } from './ResolvedImage';
import { LazyImage } from './LazyImage';
import { ModelRating } from './ModelRating';
import { MobileModelDetail } from './MobileModelDetail';
import Masonry, { ResponsiveMasonry } from "react-responsive-masonry";
import { getSystemSettings } from '../../lib/api';
import { useTranslation } from 'react-i18next';
// @ts-ignore
import hangarBackground from 'figma:asset/606ec628594df70a7a26a7dfe1d264f6fae605a0.png';

interface ModelDetailProps {
  model: Model;
  onBack: () => void;
  onUpload: (file: File) => void;
  onUpdateCover: (file: File) => void;
  onDeleteImage: (path: string) => void;
  onStyleTransfer?: (referenceImageUrl: string, subjectFile: File) => void;
  isLoggedIn: boolean;
  onLoginRequest: () => void;
  isActivated: boolean;
  onActivate: () => Promise<void> | void;
  onActivateAndScan?: (file: File) => void;
  onDeactivate: () => void;
  isUpdatingCover?: boolean;
}

// Custom hook to detect screen size (matching Tailwind 'md' breakpoint = 768px)
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const checkDesktop = () => {
      setIsDesktop(window.matchMedia('(min-width: 768px)').matches);
    };
    
    // Initial check
    checkDesktop();
    
    const mediaQuery = window.matchMedia('(min-width: 768px)');
    // Modern browsers use addEventListener
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', checkDesktop);
      return () => mediaQuery.removeEventListener('change', checkDesktop);
    } else {
      // Fallback for older browsers
      mediaQuery.addListener(checkDesktop);
      return () => mediaQuery.removeListener(checkDesktop);
    }
  }, []);

  return isDesktop;
}

// SVG Paths from Figma
const svgPaths = {
  p121f7580: "M5.99604 3.99736C8.47968 3.99736 10.4931 3.32623 10.4931 2.49835C10.4931 1.67047 8.47968 0.99934 5.99604 0.99934C3.5124 0.99934 1.49901 1.67047 1.49901 2.49835C1.49901 3.32623 3.5124 3.99736 5.99604 3.99736Z",
  p122b3800: "M1.49901 2.49835V9.49373C1.49901 9.89129 1.9728 10.2726 2.81616 10.5537C3.65952 10.8348 4.80335 10.9927 5.99604 10.9927C7.18873 10.9927 8.33256 10.8348 9.17592 10.5537C10.0193 10.2726 10.4931 9.89129 10.4931 9.49373V2.49835",
  p203476e0: "M8 12.6667L3.33333 8L8 3.33333",
  p2fdc6600: "M1.49901 5.99604C1.49901 6.3936 1.9728 6.77488 2.81616 7.056C3.65952 7.33712 4.80335 7.49505 5.99604 7.49505C7.18873 7.49505 8.33256 7.33712 9.17592 7.056C10.0193 6.77488 10.4931 6.3936 10.4931 5.99604",
  p33f6ec00: "M13.9999 9.99938V12.666C13.9999 13.0197 13.8594 13.3588 13.6094 13.6089C13.3593 13.8589 13.0202 13.9994 12.6665 13.9994H3.33321C2.97959 13.9994 2.64045 13.8589 2.3904 13.6089C2.14035 13.3588 1.99988 13.0197 1.99988 12.666V9.99938",
  p3bf6f240: "M11.333 5.33321L7.9997 1.99988L4.66637 5.33321",
};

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

function DeactivateConfirmDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }) {
  const { t } = useTranslation();
  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] bg-black/80 flex items-center justify-center px-8 py-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        className="bg-[#0c0f12] border border-red-500/30 p-6 max-w-sm w-full relative shadow-[0_0_30px_rgba(239,68,68,0.15)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-4 right-4 text-zinc-500 hover:text-white">
            <X size={20} />
        </button>

        <div className="flex flex-col items-center text-center gap-4">
            <div className="w-12 h-12 bg-red-500/10 rounded-full flex items-center justify-center border border-red-500/30 text-red-500">
                <Trash2 size={24} />
            </div>
            
            <h3 className="text-xl font-['Orbitron'] font-bold text-white">{t('modelDetail.confirmDeactivateTitle')}</h3>
            
            <p className="text-zinc-400 text-sm leading-relaxed whitespace-pre-line">
                {t('modelDetail.confirmDeactivateDesc')}
            </p>

            <div className="flex w-full gap-3 mt-4">
                <button 
                    onClick={onClose}
                    className="flex-1 py-2 border border-zinc-700 hover:bg-zinc-800 text-zinc-300 font-['Orbitron'] text-sm transition-colors"
                >
                    {t('common.back')}
                </button>
                <button 
                    onClick={() => {
                        onClose();
                        onConfirm();
                    }}
                    className="flex-1 py-2 bg-red-500 hover:bg-red-600 text-white font-bold font-['Orbitron'] text-sm transition-colors shadow-[0_0_15px_rgba(239,68,68,0.4)]"
                >
                    {t('modelDetail.confirmDelete')}
                </button>
            </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

function AuthPrompt({ onClose, onLogin }: { onClose: () => void; onLogin: () => void }) {
  const { t } = useTranslation();
  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] bg-black/80 flex items-center justify-center px-8 py-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        className="bg-[#0c0f12] border border-primary-accent/30 p-6 max-w-sm w-full relative shadow-[0_0_30px_rgba(0,236,212,0.15)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-4 right-4 text-zinc-500 hover:text-white">
            <X size={20} />
        </button>

        <div className="flex flex-col items-center text-center gap-4">
            <div className="w-12 h-12 bg-primary-accent/10 rounded-full flex items-center justify-center border border-primary-accent/30 text-primary-accent">
                <Lock size={24} />
            </div>
            
            <h3 className="text-xl font-['Orbitron'] font-bold text-white">{t('modelDetail.accessRequiredTitle')}</h3>
            
            <p className="text-zinc-400 text-sm leading-relaxed whitespace-pre-line">
                {t('modelDetail.accessRequiredDesc')}
            </p>

            <div className="flex w-full gap-3 mt-4">
                <button 
                    onClick={onClose}
                    className="flex-1 py-2 border border-zinc-700 hover:bg-zinc-800 text-zinc-300 font-['Orbitron'] text-sm transition-colors"
                >
                    {t('common.cancel')}
                </button>
                <button 
                    onClick={() => {
                        onClose();
                        onLogin();
                    }}
                    className="flex-1 py-2 bg-primary-accent hover:bg-primary-accent-hover text-black font-bold font-['Orbitron'] text-sm transition-colors shadow-[0_0_15px_rgba(0,236,212,0.4)]"
                >
                    {t('modelDetail.loginRegister')}
                </button>
            </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export function ModelDetail({ model, onBack, onUpload, onUpdateCover, onDeleteImage, onStyleTransfer, isLoggedIn, onLoginRequest, isActivated, onActivate, onActivateAndScan = () => {}, onDeactivate, isUpdatingCover }: ModelDetailProps) {
  const { t } = useTranslation();
  const [lightboxImage, setLightboxImage] = React.useState<string | null>(null);
  const [showAuthPrompt, setShowAuthPrompt] = React.useState(false);
  const [showDeactivatePrompt, setShowDeactivatePrompt] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const coverInputRef = React.useRef<HTMLInputElement>(null);
  const styleTransferInputRef = React.useRef<HTMLInputElement>(null);
  const [pendingReferenceImage, setPendingReferenceImage] = React.useState<string | null>(null);
  const isDesktop = useIsDesktop();
  
  // Removed dynamic system setting check to ensure feature availability
  // const [coverUpdateEnabled, setCoverUpdateEnabled] = useState(true);

  // useEffect(() => {
  //    getSystemSettings().then(s => {
  //       if (s.enable_cover_update !== undefined) {
  //           setCoverUpdateEnabled(s.enable_cover_update);
  //       }
  //    }).catch(console.error);
  // }, []);

  // The main hero image is the cover image, or the first one in the gallery
  const heroImageRaw = model.coverImage || model.gallery[0];
  const heroImage = typeof heroImageRaw === 'string' ? heroImageRaw : (heroImageRaw?.url || '');

  // Filter out cover image for the gallery list
  const visibleGallery = React.useMemo(() => {
     if (!model.coverImage) return model.gallery;
     return model.gallery.filter(item => {
         const url = typeof item === 'string' ? item : item.url;
         return url !== model.coverImage;
     });
  }, [model.gallery, model.coverImage]);

  const validateFile = (file: File): boolean => {
    // 1. Check MIME type
    if (!file.type.startsWith('image/')) {
        alert(t('modelDetail.alertInvalidImage', { name: file.name }));
        return false;
    }
    // 2. Check Extension
    const ext = file.name.split('.').pop()?.toLowerCase();
    const validExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'];
    if (!ext || !validExts.includes(ext)) {
        alert(t('modelDetail.alertUnsupportedExt', { ext }));
        return false;
    }
    // 3. Check Size (10MB)
    if (file.size > 10 * 1024 * 1024) {
        alert(t('modelDetail.alertSizeLimit', { name: file.name }));
        return false;
    }
    return true;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (validateFile(file)) {
        onUpload(file);
      }
      // Reset input value to allow selecting the same file again if needed
      if (e.target) e.target.value = '';
    }
  };

  const handleCoverFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (validateFile(file)) {
        onUpdateCover(file);
      }
      if (e.target) e.target.value = '';
    }
  };

  const handleUploadClick = () => {
    if (!isLoggedIn) {
      setShowAuthPrompt(true);
    } else {
      fileInputRef.current?.click();
    }
  };
  
  const handleCoverClick = () => {
      if (isActivated) {
          coverInputRef.current?.click();
      }
  };
  
  const handleActivateClick = () => {
    if (!isLoggedIn) {
        setShowAuthPrompt(true);
        return;
    } else {
        if (model.status === 'lit' && !model.ownerId) {
             return;
        }
        return onActivate();
    }
  };

  const handleStyleTransferClick = (referenceImageUrl: string) => {
    setPendingReferenceImage(referenceImageUrl);
    styleTransferInputRef.current?.click();
  };

  const handleStyleTransferFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && pendingReferenceImage && onStyleTransfer) {
      if (validateFile(file)) {
        onStyleTransfer(pendingReferenceImage, file);
      }
      if (e.target) e.target.value = '';
      setPendingReferenceImage(null);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, x: '100%' }} 
      animate={{ opacity: 1, x: 0 }} 
      exit={{ opacity: 0, x: '100%' }}
      transition={{ type: "spring", bounce: 0, duration: 0.4 }}
      className="fixed inset-0 z-[100] bg-[#0c0f12] flex flex-col overflow-y-auto overflow-x-hidden"
    >
      <input 
          type="file" 
          ref={fileInputRef} 
          className="hidden" 
          accept="image/*"
          onChange={handleFileChange}
      />
      <input 
          type="file" 
          ref={coverInputRef} 
          className="hidden" 
          accept="image/*"
          onChange={handleCoverFileChange}
      />
      <input 
          type="file" 
          ref={styleTransferInputRef} 
          className="hidden" 
          accept="image/*"
          onChange={handleStyleTransferFileChange}
      />

      {/* =====================================================================================
          MOBILE VIEW (Rendered only on non-desktop to prevent Recharts errors in hidden state)
          ===================================================================================== */}
      {!isDesktop && (
        <div className="w-full min-h-screen">
           <MobileModelDetail 
              model={model}
              onBack={onBack}
              onUpload={onUpload}
              onUpdateCover={onUpdateCover}
              onDeleteImage={onDeleteImage}
              isLoggedIn={isLoggedIn}
              onLoginRequest={() => setShowAuthPrompt(true)}
              onActivate={handleActivateClick}
              onActivateAndScan={onActivateAndScan}
              onDeactivate={() => setShowDeactivatePrompt(true)}
              isActivated={isActivated}
              isUpdatingCover={isUpdatingCover}
           />
        </div>
      )}

      {/* =====================================================================================
          DESKTOP VIEW (Rendered only on desktop to prevent Recharts errors in hidden state)
          ===================================================================================== */}
      {isDesktop && (
        <div className="flex flex-col w-full min-h-screen">
           {/* Background Decor */}
          <div className="absolute inset-0 pointer-events-none fixed">
             <div className="absolute top-0 right-0 w-2/3 h-full bg-gradient-to-l from-primary-accent/10 to-transparent" />
             <div className="absolute inset-0 bg-[linear-gradient(rgba(0,236,212,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(0,236,212,0.05)_1px,transparent_1px)] bg-[size:40px_40px]" />
          </div>

          {/* Navigation */}
          <div className="relative z-50 flex items-center justify-between p-4 md:p-6 sticky top-0 bg-[#0c0f12]/90 backdrop-blur-md border-b border-white/10">
            <button 
              onClick={onBack}
              className="group flex items-center space-x-2 text-primary-accent hover:text-white transition-colors"
            >
              <div className="p-2 border border-primary-accent/30 bg-zinc-900/50 rounded-none group-hover:border-primary-accent">
                <ArrowLeft size={20} />
              </div>
              <span className="font-['Orbitron'] text-sm tracking-widest hidden md:inline">{t('modelDetail.backToHangar')}</span>
            </button>

            <div className="flex items-center space-x-4">
               {/* Action Button */}
               {isActivated ? (
                   <div className="flex items-center gap-2">
                       <button 
                          onClick={() => setShowDeactivatePrompt(true)}
                          className="flex items-center space-x-2 px-4 py-2 bg-red-500/10 border border-red-500/50 text-red-500 hover:bg-red-500 hover:text-white transition-all font-['Orbitron'] text-sm tracking-widest"
                        >
                          <Trash2 size={16} />
                          <span className="hidden sm:inline">{t('modelDetail.deactivate')}</span>
                        </button>
                       <button 
                          onClick={handleUploadClick}
                          className="group flex items-center space-x-2 px-4 py-2 bg-primary-accent/10 border border-primary-accent/50 text-primary-accent hover:bg-primary-accent hover:text-[#0c0f12] transition-all font-['Orbitron'] text-sm tracking-widest"
                        >
                          <Upload size={16} className="text-primary-accent group-hover:text-[#0c0f12] transition-colors" />
                          <span className="hidden sm:inline">{t('modelDetail.uploadData')}</span>
                        </button>
                   </div>
               ) : (
                   <button 
                      onClick={handleActivateClick}
                      className="flex items-center space-x-2 px-4 py-2 bg-primary-accent border border-primary-accent text-black hover:bg-primary-accent-hover transition-all font-['Orbitron'] text-sm tracking-widest font-bold shadow-[0_0_15px_rgba(0,236,212,0.4)]"
                    >
                      <span className="hidden sm:inline">{t('modelDetail.activateUnit')}</span>
                      <span className="sm:hidden">ACTIVATE</span>
                    </button>
               )}
            </div>
          </div>

          <div className="flex-1 max-w-7xl mx-auto w-full relative z-10 p-4 md:p-8 pb-[32px]">
            
            {/* Top Section: Info Card Layout */}
            <div className="flex flex-col lg:flex-row gap-8 lg:gap-12 mb-12">
              
              {/* Left: The "Card" Design */}
              <div className="w-full lg:w-[500px] flex-shrink-0 flex justify-center">
                <div 
                    onClick={handleCoverClick}
                    className={clsx(
                        "relative w-full aspect-square bg-black rounded-none border-[3px] border-zinc-800 overflow-hidden shadow-2xl relative group",
                        isActivated ? "cursor-pointer hover:border-primary-accent transition-colors" : ""
                    )}
                >
                  {/* Card Frame Borders */}
                  <div className="absolute top-0 inset-x-0 h-16 bg-gradient-to-b from-black/80 to-transparent z-20" />
                  <div className="absolute bottom-0 inset-x-0 h-32 bg-gradient-to-t from-black/90 via-black/50 to-transparent z-20" />

                  {/* Decorative Tech Lines */}
                  <div className="absolute top-6 left-6 w-2 h-12 bg-white/20 z-30" />
                  <div className="absolute top-6 left-6 w-12 h-2 bg-white/20 z-30" />
                  
                  <div className="absolute top-6 right-6 flex items-center space-x-2 z-30 opacity-70">
                    <div className="w-2 h-2 bg-white rounded-none" />
                    <span className="font-['Orbitron'] text-xs text-white tracking-widest">{t('modelDetail.hangar')}</span>
                  </div>

                  {/* Persistent Edit Indicator */}
                  {isActivated && !isUpdatingCover && (
                      <div className="absolute bottom-6 right-6 z-30 p-2 bg-black/60 border border-primary-accent/50 text-primary-accent backdrop-blur-md opacity-100 group-hover:opacity-0 transition-opacity duration-200 pointer-events-none shadow-[0_0_15px_rgba(0,236,212,0.2)]">
                          <Upload size={20} />
                      </div>
                  )}

                  {/* Overlay Hint / Loading */}
                  {isActivated && (
                      <div className={clsx(
                          "absolute inset-0 z-40 bg-black/80 flex items-center justify-center transition-opacity backdrop-blur-sm",
                          isUpdatingCover ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                      )}>
                          <div className="text-primary-accent font-['Orbitron'] font-bold flex flex-col items-center gap-3 animate-in fade-in zoom-in duration-300">
                              {isUpdatingCover ? (
                                  <>
                                    <div className="relative">
                                      {/* Spinner */}
                                      <div className="w-16 h-16 border-4 border-primary-accent/20 border-t-primary-accent rounded-full animate-spin" />
                                      {/* Inner Pulse */}
                                      <div className="absolute inset-0 flex items-center justify-center">
                                          <div className="w-8 h-8 bg-primary-accent/20 rounded-full animate-pulse" />
                                      </div>
                                    </div>
                                    <div className="text-center">
                                      <span className="tracking-widest block text-sm">{t('modelDetail.neuralLink')}</span>
                                      <span className="text-xs text-primary-accent/70 mt-1 block animate-pulse">
                                          {t('modelDetail.processingWait')}
                                      </span>
                                    </div>
                                  </>
                              ) : (
                                  <>
                                    <div className="p-3 border border-primary-accent bg-primary-accent/10 rounded-full">
                                      <Upload size={32} />
                                    </div>
                                    <span className="tracking-widest">{t('modelDetail.updateCover')}</span>
                                  </>
                              )}
                          </div>
                      </div>
                  )}

                  {/* Hangar Background */}
                  <img 
                     src={hangarBackground} 
                     className="absolute inset-0 w-full h-full object-cover opacity-50"
                     alt=""
                  />

                  {/* Main Image */}
                  <div className="absolute inset-0 z-10 flex items-center justify-center">
                    {heroImage ? (
                      <LazyImage 
                        src={heroImage} 
                        className="w-full h-full object-contain drop-shadow-2xl"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-500">
                        <Database size={48} />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Technical Details & Stats */}
              <div className="flex-1 flex flex-col justify-center space-y-6">
                 <div className="border-l-4 border-primary-accent pl-6">
                    <h1 className="text-4xl md:text-6xl font-black text-white font-['Orbitron'] mb-2 uppercase">
                      {model.name}
                    </h1>
                    <div className="flex flex-wrap gap-2 mb-4">
                      {model.tags.map(tag => (
                        <span key={tag} className="text-xs bg-primary-accent/20 text-primary-accent px-2 py-1 rounded-none border border-primary-accent/20 font-mono">
                          #{tag}
                        </span>
                      ))}
                    </div>
                 </div>

                 <div className="grid grid-cols-2 gap-4">
                    <div className="bg-zinc-900/50 p-4 border border-white/5 rounded-none">
                       <div className="text-zinc-500 text-xs font-mono mb-1">{t('modelDetail.grade')}</div>
                       <div className="text-xl font-bold font-['Orbitron'] text-white">{model.grade}</div>
                    </div>
                    <div className="bg-zinc-900/50 p-4 border border-white/5 rounded-none">
                       <div className="text-zinc-500 text-xs font-mono mb-1">{t('modelDetail.scale')}</div>
                       <div className="text-xl font-bold font-['Orbitron'] text-white">{model.scale}</div>
                    </div>
                    <div className="bg-zinc-900/50 p-4 border border-white/5 rounded-none col-span-2">
                       <div className="text-zinc-500 text-xs font-mono mb-1">{t('modelDetail.dataLog')}</div>
                       <div className="text-sm text-zinc-300 leading-relaxed">
                          {model.description}
                       </div>
                    </div>
                 </div>

                 <ModelRating model={model} />
              </div>
            </div>

            {/* Bottom Section: Masonry Gallery */}
            <div className="mt-16 mb-8">
              <div className="flex items-center mb-6 space-x-4">
                 <h3 className="text-2xl font-bold font-['Orbitron'] text-white">{t('modelDetail.visualArchives')}</h3>
                 <div className="h-px flex-1 bg-zinc-800" />
              </div>
              
              {visibleGallery.length === 0 ? (
                <div className="text-center py-20 border border-dashed border-zinc-800 rounded-none bg-zinc-900/20">
                   <p className="text-zinc-600 font-mono">
                      {isActivated ? t('modelDetail.noVisualData') : t('modelDetail.activateToBuild')}
                   </p>
                   {isActivated ? (
                       <button 
                          onClick={handleUploadClick}
                          className="mt-4 text-primary-accent hover:text-white font-['Orbitron'] text-sm"
                       >
                         {t('modelDetail.uploadImage')}
                       </button>
                   ) : (
                       <button 
                          onClick={handleActivateClick}
                          disabled={model.status === 'lit' && !model.ownerId}
                          className={clsx(
                              "mt-4 text-sm font-['Orbitron'] font-bold",
                              model.status === 'lit' && !model.ownerId
                               ? "text-zinc-500 cursor-not-allowed"
                               : "text-primary-accent hover:text-white"
                          )}
                       >
                         {model.status === 'lit' && !model.ownerId ? t('modelDetail.activated') : t('modelDetail.initDataConnection')}
                       </button>
                   )}
                </div>
              ) : (
                <ResponsiveMasonry columnsCountBreakPoints={{350: 1, 750: 2, 900: 3, 1200: 4}}>
                  <Masonry gutter="16px">
                    {visibleGallery.map((item, idx) => {
                      const src = typeof item === 'string' ? item : (item.thumbnailUrl || item.url);
                      const fullSrc = typeof item === 'string' ? item : item.url;
                      return (
                          <div key={idx} className="relative group overflow-hidden rounded-none bg-zinc-900 border border-zinc-800 hover:border-primary-accent/50 transition-colors">
                             <div onClick={() => setLightboxImage(fullSrc)} className="cursor-zoom-in">
                                <LazyImage 
                                  src={src} 
                                  className="w-full h-auto object-cover opacity-80 group-hover:opacity-100 transition-opacity duration-300"
                                />
                             </div>
                             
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
                             
                             {/* Index Number */}
                             <div className="absolute bottom-2 left-2 text-[10px] font-mono text-white/50 bg-black/50 px-1 rounded-none">
                                {String(idx + 1).padStart(2, '0')}
                             </div>
                          </div>
                      );
                    })}
                  </Masonry>
                </ResponsiveMasonry>
              )}
            </div>
          </div>
        </div>
      )}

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

      <AnimatePresence>
        {showAuthPrompt && (
          <AuthPrompt 
            onClose={() => setShowAuthPrompt(false)} 
            onLogin={onLoginRequest} 
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showDeactivatePrompt && (
          <DeactivateConfirmDialog 
            onClose={() => setShowDeactivatePrompt(false)}
            onConfirm={onDeactivate}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
