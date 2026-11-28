import { useEffect, useState } from 'react'

// data/ 원본 폴더 트리. scripts/export_raw_inventory.py 가 만든 정적 JSON 을 읽기만 한다.
const SOURCE = `${import.meta.env.BASE_URL}data/raw_inventory.json`

let inventoryPromise = null

function loadInventory() {
  if (!inventoryPromise) {
    inventoryPromise = fetch(SOURCE).then((res) => {
      if (!res.ok) throw new Error(`raw_inventory.json: HTTP ${res.status}`)
      return res.json()
    })
    inventoryPromise.catch(() => { inventoryPromise = null })
  }
  return inventoryPromise
}

function formatSize(bytes) {
  if (bytes == null) return '확인 필요'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

function TreeIcon({ type }) {
  const folder = type === 'folder' || type === 'group'
  return (
    <svg className="tree-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {folder
        ? <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
        : <path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20zM14 3.5v4h4" />}
    </svg>
  )
}

function NodeLabel({ node }) {
  const isFolder = node.type === 'folder' || node.type === 'group'
  // 생성 자료처럼 용량이 아닌 요약값을 보여줄 노드는 meta 문자열을 직접 넘긴다.
  const meta = node.meta !== undefined
    ? node.meta
    : isFolder
      ? `${node.file_count.toLocaleString('ko-KR')}개 · ${formatSize(node.size)}`
      : node.type === 'entry'
        ? `압축 전 ${formatSize(node.size)}`
        : formatSize(node.size)
  return (
    <span className="tree-label">
      <TreeIcon type={node.type} />
      <span className="tree-text">
        <span className="tree-name-row">
          <span className="tree-name" title={node.name}>{node.name}</span>
          {!isFolder && node.format && <span className="tree-format">{node.format}</span>}
        </span>
        {node.note && <span className="tree-note">{node.note}</span>}
        {node.parts && <span className="tree-note">구성 {node.parts.join(' · ')}</span>}
      </span>
      {meta && <span className="tree-meta">{meta}</span>}
    </span>
  )
}

function TreeNode({ node }) {
  if (!node.children?.length && node.type !== 'folder') {
    return (
      <li className="tree-leaf">
        <NodeLabel node={node} />
        {node.action && (
          <button type="button" className="tree-action" onClick={node.action.onClick}>{node.action.label}</button>
        )}
      </li>
    )
  }
  if (!node.children?.length) {
    return (
      <li className="tree-leaf is-empty-folder">
        <NodeLabel node={node} />
      </li>
    )
  }
  return (
    <li>
      <details open={node.open || undefined}>
        <summary>
          <span className="tree-chevron" aria-hidden="true" />
          <NodeLabel node={node} />
        </summary>
        <ul className="tree-children">
          {node.children.map((child) => <TreeNode key={child.key ?? `${child.type}:${child.name}`} node={child} />)}
        </ul>
      </details>
    </li>
  )
}

export function DataTree({ nodes }) {
  return (
    <div className="raw-data-tree">
      <ul className="tree-root">
        {nodes.map((child) => <TreeNode key={child.key ?? `${child.type}:${child.name}`} node={child} />)}
      </ul>
    </div>
  )
}

export default function RawDataTree() {
  const [inventory, setInventory] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    loadInventory()
      .then((data) => { if (alive) setInventory(data) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])

  if (failed) return <p className="tree-status">원본 자료 목록을 불러오지 못했습니다.</p>
  if (!inventory) return <p className="tree-status">원본 자료 목록을 불러오는 중…</p>

  const { tree } = inventory
  return (
    <div className="raw-data-tree">
      <p className="tree-summary">
        <b>data/</b> 파일 {tree.file_count.toLocaleString('ko-KR')}개 · {formatSize(tree.size)}
      </p>
      <ul className="tree-root">
        {tree.children.map((child) => <TreeNode key={`${child.type}:${child.name}`} node={child} />)}
      </ul>
    </div>
  )
}
