import React, { useState, useCallback } from 'react';

interface ImageUploaderProps {
  id: string;
  title: string;
  onImageUpload: (file: File, base64: string) => void;
  disabled: boolean;
}

const ImageUploader: React.FC<ImageUploaderProps> = ({ id, title, onImageUpload, disabled }) => {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = useCallback((file: File | null) => {
    if (file) {
      if (file.size > 4 * 1024 * 1024) { // 4MB limit
          setError('File is too large. Max size is 4MB.');
          setPreview(null);
          return;
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          setError('Invalid file type. Please use JPG, PNG, or WebP.');
          setPreview(null);
          return;
      }
      setError(null);
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        setPreview(reader.result as string);
        onImageUpload(file, base64String);
      };
      reader.readAsDataURL(file);
    }
  }, [onImageUpload]);
  
  const onDragOver = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
  };

  const onDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    if(disabled) return;
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleFileChange(files[0]);
    }
  };

  return (
    <div className="w-full">
      <label
        htmlFor={id}
        onDragOver={onDragOver}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center w-full h-64 border-2 border-dashed rounded-lg cursor-pointer transition-colors
        ${disabled ? 'bg-gray-800 border-gray-700 cursor-not-allowed' : 'bg-gray-800/50 border-gray-600 hover:bg-gray-800/80 hover:border-gray-500'}
        ${preview ? 'border-indigo-500' : ''}`}
      >
        {preview ? (
          <img src={preview} alt={title} className="object-contain h-full w-full p-2" />
        ) : (
          <div className="flex flex-col items-center justify-center pt-5 pb-6">
            <svg className="w-8 h-8 mb-4 text-gray-500" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 20 16">
                <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2"/>
            </svg>
            <p className="mb-2 text-sm text-gray-400"><span className="font-semibold">Click to upload</span> or drag and drop</p>
            <p className="text-xs text-gray-500">{title}</p>
          </div>
        )}
        <input id={id} type="file" className="hidden" onChange={(e) => handleFileChange(e.target.files ? e.target.files[0] : null)} disabled={disabled} accept="image/jpeg, image/png, image/webp" />
      </label>
      {error && <p className="text-red-500 text-sm mt-2">{error}</p>}
    </div>
  );
};

export default ImageUploader;
