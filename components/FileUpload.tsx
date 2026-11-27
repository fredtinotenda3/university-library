"use client";

import { IKImage, ImageKitProvider, IKUpload, IKVideo } from "imagekitio-next";
import { useId, useRef, useState } from "react";
import Image from "next/image";
import config from "@/lib/config";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const { publicKey, urlEndpoint } = config.env.imagekit;

const authenticator = async () => {
  const response = await fetch("/api/imagekit", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? "Too many upload attempts. Please wait a few minutes."
        : `Upload authorisation failed (${response.status})`,
    );
  }
  const { signature, expire, token } = await response.json();
  return { token, expire, signature };
};

interface Props {
  type: "image" | "video";
  accept: string;
  placeholder: string;
  folder: string;
  variant: "dark" | "light";
  onFileChange: (filePath: string) => void;
  value?: string;
  /** Private files (member ID documents) are never served publicly. */
  isPrivateFile?: boolean;
}

const LIMIT_MB = { image: 10, video: 50 } as const;

const FileUpload = ({
  type, accept, placeholder, folder, variant, onFileChange, value, isPrivateFile = false,
}: Props) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const statusId = useId();
  const [filePath, setFilePath] = useState<string | null>(value || null);
  const [progress, setProgress] = useState(0);

  const styles = {
    button: variant === "dark" ? "bg-dark-300" : "bg-light-600 border-gray-100 border",
    placeholder: variant === "dark" ? "text-light-100" : "text-slate-500",
    text: variant === "dark" ? "text-light-100" : "text-dark-400",
  };

  const fail = (description: string) =>
    toast({ title: `${type === "image" ? "Image" : "Video"} upload failed`, description, variant: "destructive" });

  const onValidate = (file: File) => {
    if (file.size > LIMIT_MB[type] * 1024 * 1024) {
      fail(`Please choose a file smaller than ${LIMIT_MB[type]}MB.`);
      return false;
    }
    if (!file.type.startsWith(`${type}/`)) {
      fail(`That is not ${type === "image" ? "an image" : "a video"} file.`);
      return false;
    }
    return true;
  };

  return (
    <ImageKitProvider publicKey={publicKey} urlEndpoint={urlEndpoint} authenticator={authenticator}>
      <IKUpload
        ref={inputRef}
        onError={(e: { message?: string }) => { setProgress(0); fail(e?.message || "Please try again."); }}
        onSuccess={(res: { filePath: string }) => {
          setFilePath(res.filePath);
          setProgress(0);
          onFileChange(res.filePath);
          toast({ title: "Upload complete", description: "Your file was uploaded." });
        }}
        useUniqueFileName
        isPrivateFile={isPrivateFile}
        validateFile={onValidate}
        onUploadStart={() => setProgress(1)}
        onUploadProgress={({ loaded, total }: ProgressEvent) => setProgress(Math.max(1, Math.round((loaded / total) * 100)))}
        folder={folder}
        accept={accept}
        className="hidden"
        tabIndex={-1}
      />

      <button
        type="button"
        className={cn("upload-btn focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary", styles.button)}
        onClick={() => inputRef.current?.click()}
        aria-describedby={statusId}
      >
        <Image src="/icons/upload.svg" alt="" width={20} height={20} className="object-contain" />
        <span className={cn("text-base", styles.placeholder)}>{filePath ? "Replace file" : placeholder}</span>
      </button>

      <p id={statusId} role="status" className={cn("upload-filename", styles.text)}>
        {progress > 0 && progress < 100 ? `Uploading… ${progress}%` : filePath ? "File uploaded ✓" : `Max ${LIMIT_MB[type]}MB`}
      </p>

      {progress > 0 && progress < 100 && (
        <div className="w-full rounded-full bg-green-200" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="progress" style={{ width: `${progress}%` }}>{progress}%</div>
        </div>
      )}

      {filePath && !isPrivateFile && type === "image" && (
        <IKImage alt="Uploaded preview" path={filePath} width={500} height={300} />
      )}
      {filePath && !isPrivateFile && type === "video" && (
        <IKVideo path={filePath} controls className="h-96 w-full rounded-xl" />
      )}
    </ImageKitProvider>
  );
};

export default FileUpload;
