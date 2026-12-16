# box-out

Reviewing a personal photo and video library, deciding what to keep, and moving the rest aside in a way
that can be undone and copied to other copies of the library.

The UI is in English and Traditional Chinese; `_zh-TW_` gives the one Chinese form each term takes in UI copy.

## Library and runs

**Library**:
A folder of photos and videos that the person opens in box-out, such as an unzipped Google Takeout export.
_Avoid_: Reel, roll, album
_zh-TW_: 媒體庫

**Asset**:
One photo or video in a library, with its companions.
_Avoid_: Frame, item, file (when the companions are meant too)

**Companion**:
A file that belongs to an asset and goes wherever it goes: a Takeout sidecar or a Live Photo clip.
_Avoid_: Sidecar (it is only one kind of companion)

**Local run**:
A free pass that judges every asset on the person's own computer, with no network use.
_Avoid_: Scan, auto-scan, quick run
_zh-TW_: 本機執行

**Full run**:
A local run followed by a review of each asset by an AI provider, paid for with the person's own key.
_Avoid_: AI scan, cloud run
_zh-TW_: 完整執行

## Deciding

**Suggestion**:
box-out's proposal for an asset, keep or delete, with a reason of at most 20 words.
_Avoid_: Flag, pre-pick, recommendation
_zh-TW_: 建議

**Category**:
Why a suggestion was made: good, blurry, dark, screenshot, accidental, duplicate (not the keeper of its
look-alike group), document, or other.
_Avoid_: Flag type, tag

**Look-alike group**:
Assets from the same day that are near-copies of each other.
_Avoid_: Burst, duplicate set, cluster
_zh-TW_: 相似檔案

**Keeper**:
The one asset in a look-alike group that is kept.
_Avoid_: Best shot, pick
_zh-TW_: 保留首選

**Mark**:
The person's own keep-or-delete decision on an asset. A mark always outranks a suggestion.
_Avoid_: Pick, select, check
_zh-TW_: 標記

## Moving aside

**Apply**:
Moving every asset marked delete, with its companions, into the deleted folder.
_Avoid_: Delete, purge, clean up
_zh-TW_: 套用

**Export**:
The form Apply takes when the browser can only read the library: a delete list and move scripts, with
no files moved.
_Avoid_: Download

**Deleted folder**:
The folder that applied assets are moved into, inside the library unless the person chooses another.
_Avoid_: Trash, bin, recycle bin
_zh-TW_: 「已刪除」資料夾

**Batch**:
The assets moved by one Apply, kept together so they can be restored together.
_Avoid_: Session, run

**Manifest**:
The record written with each batch of what moved, used to repeat the same deletions in Google Photos or an
rclone remote.
_Avoid_: Log, report

**Restore**:
Putting a whole batch back where it came from.
_Avoid_: Undo, undelete
_zh-TW_: 還原

## The app

**Info page**:
The page that explains how box-out works and why it exists. It opens by itself on a first visit and from
the header after that.
_Avoid_: Guide, help, onboarding, landing page
_zh-TW_: 說明
