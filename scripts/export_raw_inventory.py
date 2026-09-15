"""Export a read-only tree of the raw ``data/`` folder for the web drawer.

Only file names, sizes and zip entry lists are read.  Nothing under ``data/``
is opened for writing, moved or extracted.  Dataset notes are copied from
``docs/DATA_INVENTORY.md``; anything not recorded there is left without a note.

Tree rules (display only, the folder hierarchy is otherwise kept as-is):
- A shapefile's sidecars (.shp/.shx/.dbf/.prj/.cpg/.fix/...) become one node.
- Single-child folder chains are merged into one path label.
- A folder with more than GROUP_MIN files is grouped by the file-name prefix
  before the first ``_`` (e.g. ``2018년``) when that yields several groups.
- Zip archives list their entries as children (the archive is not extracted).

Usage: python scripts/export_raw_inventory.py
"""

from __future__ import annotations

import json
import zipfile
from datetime import date
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUTPUT = ROOT / "web" / "public" / "data" / "raw_inventory.json"

SHAPE_SIDECARS = {".shp", ".shx", ".dbf", ".prj", ".cpg", ".fix", ".sbn", ".sbx", ".qix", ".xml"}
GROUP_MIN = 40

FORMAT_LABELS = {
    ".csv": "CSV", ".zip": "ZIP", ".xls": "XLS", ".xlsx": "XLSX", ".pdf": "PDF",
    ".hwp": "HWP", ".hwpx": "HWPX", ".txt": "TXT", ".prj": "PRJ",
}

# Relative path (posix, from data/) -> note. Source: docs/DATA_INVENTORY.md.
NOTES = {
    "격자경계(25)_라마": "500m 등 격자 폴리곤 · EPSG:5179",
    "격자경계(25)_라바": "500m 등 격자 폴리곤 · EPSG:5179",
    "격자경계(25)_마마": "500m 등 격자 폴리곤 · EPSG:5179",
    "격자경계(25)_마바": "500m 등 격자 폴리곤 · EPSG:5179",
    "격자통계500M(18-24)_인구_사업체_종사자": "2018–2024 인구·사업체·종사자 · 헤더 없음 · cp949",
    "격자통계500M(18-24)_인구_사업체_종사자/9023년": "2023 파일명 오타 · 분석 제외 (C-1)",
    "국가데이터처_SGIS 격자 통계 및 경계_1KM_20250630": "2024 1km 격자 통계·경계 (전국)",
    "국가데이터처_SGIS 행정구역 통계 및 경계_1KM_20250630": "2024 행정구역 통계 · 2025 2Q 경계 (전국)",
    "ref_code": "SGIS 코드집·이용안내 원본",
    "SOP_prj_utmk": "공식 좌표계 정의 (EPSG:5179)",
    "대구_GIS건물통합정보": "건물 폴리곤 382,697 · EPSG:5186 · 컬럼 익명",
    "대구_개별공시지가공간정보": "필지 공시지가 785,149 · EPSG:5186 · 컬럼 익명",
    "대구_대형마트": "대형마트 포인트 19 · EPSG:5187",
    "대구광역시_시내버스 정류소 위치정보_20250903.csv": "버스정류소 3,981 · 경위도 · utf-8-sig",
    "대구교통공사_역주소 및 전화번호_20250115.csv": "도시철도역 94 · 좌표 없음 (지오코딩 필요)",
    "생활_대규모점포_대구광역시.csv": "대규모점포 인허가 232 · EPSG:5174 · cp949",
    "소상공인시장진흥공단_상가(상권)정보_20260630.zip": "시도별 상가업소 · 대구 118,357 · 압축 해제 없이 읽음",
    "식품_일반음식점_대구광역시.csv": "일반음식점 인허가 97,096 (폐업 포함) · EPSG:5174 · cp949",
}


def format_of(suffix: str) -> str:
    return FORMAT_LABELS.get(suffix.lower(), suffix.lstrip(".").upper() or "파일")


def file_node(path: Path, rel: str) -> dict[str, Any]:
    node: dict[str, Any] = {
        "type": "file",
        "name": path.name,
        "format": format_of(path.suffix),
        "size": path.stat().st_size,
    }
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as archive:
            node["children"] = [
                {"type": "entry", "name": info.filename, "format": format_of(Path(info.filename).suffix),
                 "size": info.file_size}
                for info in archive.infolist()
                if not info.is_dir()
            ]
    return node


def shape_nodes(files: list[Path]) -> tuple[list[dict[str, Any]], list[Path]]:
    """Collapse shapefile sidecars into one node per .shp stem."""
    stems = {f.stem for f in files if f.suffix.lower() == ".shp"}
    nodes, rest = [], []
    for stem in sorted(stems):
        parts = [f for f in files if f.stem == stem and f.suffix.lower() in SHAPE_SIDECARS]
        nodes.append({
            "type": "file",
            "name": f"{stem}.shp",
            "format": "SHP",
            "size": sum(p.stat().st_size for p in parts),
            "file_count": len(parts),
            "parts": sorted(p.suffix.lower().lstrip(".") for p in parts),
        })
    for f in files:
        if not (f.stem in stems and f.suffix.lower() in SHAPE_SIDECARS):
            rest.append(f)
    return nodes, rest


def totals(children: list[dict[str, Any]]) -> tuple[int, int]:
    size = count = 0
    for child in children:
        size += child["size"]
        count += child.get("file_count", 1)
    return size, count


def folder_node(name: str, rel: str, children: list[dict[str, Any]], kind: str = "folder") -> dict[str, Any]:
    size, count = totals(children)
    node = {"type": kind, "name": name, "size": size, "file_count": count, "children": children}
    if rel in NOTES:
        node["note"] = NOTES[rel]
    return node


def scan(directory: Path, rel: str) -> dict[str, Any]:
    entries = sorted(directory.iterdir(), key=lambda p: p.name)
    folders = [p for p in entries if p.is_dir()]
    files = [p for p in entries if p.is_file()]

    children = [scan(p, f"{rel}/{p.name}" if rel else p.name) for p in folders]
    shapes, rest = shape_nodes(files)
    file_children = shapes + [file_node(p, f"{rel}/{p.name}" if rel else p.name) for p in rest]
    for child in file_children:
        child_rel = f"{rel}/{child['name']}" if rel else child["name"]
        if child_rel in NOTES:
            child["note"] = NOTES[child_rel]

    if len(file_children) > GROUP_MIN:
        groups: dict[str, list[dict[str, Any]]] = {}
        for child in file_children:
            groups.setdefault(child["name"].split("_", 1)[0], []).append(child)
        if len(groups) > 1:
            file_children = [folder_node(key, f"{rel}/{key}", items, kind="group") for key, items in groups.items()]

    node = folder_node(directory.name, rel, children + file_children)

    # Merge a folder whose only content is one sub-folder (e.g. zip-style wrappers).
    if len(node["children"]) == 1 and node["children"][0]["type"] == "folder":
        only = node["children"][0]
        # 배포본 래퍼처럼 안쪽 이름이 바깥 이름에 포함되면 바깥 이름만 쓴다.
        name = node["name"] if only["name"] in node["name"] else f"{node['name']} / {only['name']}"
        merged = {**only, "name": name}
        if "note" in node:
            merged["note"] = node["note"]
        return merged
    return node


def main() -> None:
    tree = scan(DATA, "")
    tree["name"] = "data"
    payload = {
        "schema_version": "1.0.0",
        "scanned_on": date.today().isoformat(),
        "source_doc": "docs/DATA_INVENTORY.md",
        "tree": tree,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {OUTPUT.relative_to(ROOT)}: {tree['file_count']} files, {tree['size'] / 1024**3:.2f} GB")


if __name__ == "__main__":
    main()
