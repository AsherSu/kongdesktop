// Mirror PackageInspector.template before sending a cloud layout to object storage.
export async function templateDependencies(file, previous = []) {
  if (file.size > 16 * 1024 * 1024) throw Error('模板布局文件不能超过 16 MB');
  let layout;
  try {
    layout = JSON.parse(await file.text());
  } catch {
    throw Error('无法读取模板布局 JSON');
  }
  const { kind, displayCount, instances } = layout || {};
  if (
    kind !== 'TEMPLATE' ||
    Object.keys(layout).length !== 3 ||
    !Number.isInteger(displayCount) ||
    displayCount < 1 ||
    displayCount > 16 ||
    !Array.isArray(instances) ||
    instances.length > 256
  )
    throw Error('请选择云端桌面模板布局文件，检查显示器数量和实例列表');
  const previousFlags = new Map(previous.map((d) => [d.versionId, d.required]));
  const refs = new Set();
  for (const item of instances) {
    if (
      !item ||
      Object.keys(item).length !== 6 ||
      !Number.isInteger(item.display) ||
      item.display < 0 ||
      item.display >= displayCount ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(item.versionId) ||
      !['x', 'y', 'width', 'height'].every(
        (k) => Number.isFinite(item[k]) && item[k] >= 0 && item[k] <= 1,
      ) ||
      !item.width ||
      !item.height
    )
      throw Error('请检查模板内的资源版本、显示器编号和布局坐标');
    refs.add(item.versionId);
  }
  if (refs.size > 64) throw Error('每个模板最多引用 64 个资源版本');
  return Array.from(refs, (versionId) => ({
    versionId,
    required: previousFlags.get(versionId) ?? true,
  }));
}
