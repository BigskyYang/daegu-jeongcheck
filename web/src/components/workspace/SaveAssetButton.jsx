import { assetKey } from '../../state.js'

// 결과물(새 축·파생 데이터)을 생성 자료에 저장한다. 자동 저장하지 않고 사용자가 누를 때만 저장한다.
export default function SaveAssetButton({ artifact, state, dispatch, compact = false }) {
  if (!artifact?.save) return null
  const saved = state.savedAssets.some((item) => item.key === assetKey(state.submittedQuery, artifact))
  return (
    <button
      type="button"
      className={`save-asset-button${saved ? ' is-saved' : ''}${compact ? ' is-compact' : ''}`}
      onClick={() => dispatch({ type: 'SAVE_ASSET', artifact })}
      title={saved ? '다시 누르면 최신 결과로 덮어씁니다' : '생성 자료 서랍에 저장합니다 (이 브라우저에만 저장)'}
    >
      {saved ? '저장됨 · 다시 저장' : '생성 자료에 저장'}
    </button>
  )
}
