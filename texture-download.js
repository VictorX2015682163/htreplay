// A stalled image must not keep the entire initial loading screen open forever.
export async function loadTextureWithRetry(loader, url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let imageURL;
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(45000)});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      imageURL = URL.createObjectURL(await response.blob());
      return await loader.loadAsync(imageURL);
    } catch (error) {
      if (attempt === 2) throw new Error('贴图加载失败，请检查网络后重试：' + new URL(url).pathname.split('/').pop());
    } finally {
      if (imageURL) URL.revokeObjectURL(imageURL);
    }
  }
}
