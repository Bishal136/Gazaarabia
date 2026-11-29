export const uploadService = {
  /**
   * Uploads an image to the server and returns its URL.
   * @param file File object
   * @param folder Folder name to save the image (e.g., "products", "material-care")
   * @returns URL string of the uploaded file
   */
  async uploadImage(file: File, folder: string): Promise<string> {
    const form = new FormData();
    form.append("file", file);

    const res = await fetch(`/api/upload?folder=${encodeURIComponent(folder)}`, {
      method: "POST",
      body: form,
    });

    if (!res.ok) {
      const error = await res.text();
      throw new Error(`Failed to upload image: ${error}`);
    }

    const data = await res.json();
    return data.url;
  },

   //  MULTIPLE IMAGE UPLOAD
  async uploadMultiple(files: File[], folder: string, token?: string) {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append("files", file);
    });

    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const res = await fetch(`/api/uploads?folder=${encodeURIComponent(folder)}`, {
      method: "POST",
      headers,
      body: formData,
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Upload failed");
    return data.urls; // returns array of urls
  },

  //  NEW — VIDEO UPLOAD
  async uploadVideo(file: File, folder: string, token?: string): Promise<string> {
    const allowedTypes = [
      "video/mp4",
      "video/webm",
      "video/quicktime",
      "video/ogg",
      "video/x-matroska",
      "video/x-msvideo",
    ];
    const allowedExtensions = ["mp4", "webm", "mov", "ogg", "mkv", "avi"];
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const maxSize = 1024 * 1024 * 1024; // 1GB

    if (!allowedTypes.includes(file.type) && !allowedExtensions.includes(ext)) {
      throw new Error("Only MP4, WEBM, MOV, or OGG videos are allowed");
    }

    if (file.size > maxSize) {
      throw new Error("Video size must be under 1GB");
    }

    const formData = new FormData();
    formData.append("files", file);

    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const res = await fetch(
      `/api/uploads/video?folder=${encodeURIComponent(folder)}`,
      {
        method: "POST",
        headers,
        body: formData,
      }
    );

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Video upload failed");

    return data.urls[0];
  },

};
