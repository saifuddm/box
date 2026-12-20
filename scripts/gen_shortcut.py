"""Generate the iOS "Send to Boxjelly" share-sheet Shortcut and sign it so iPhones can add it.

Usage (macOS, signed in to iCloud): npm run shortcut
  = python3 scripts/gen_shortcut.py [--origin https://box.example.com] [--unsigned out.plist]

Writes public/Send to Boxjelly.shortcut, which the /share page links to. The Shortcut shows in the share sheet for
photos, files, links, and text. It posts each shared item as a form to the Worker's /api/share: the first makes a box,
and each later one adds to it. Then Open URLs opens the box's handoff page in Safari.

Signing runs `shortcuts sign --mode anyone`, which sends the Shortcut to Apple and signs it as the iCloud account
signed in on this Mac. Self-hosters pass --origin so the Shortcut posts to their own Worker.
"""
import argparse
import plistlib
import subprocess
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "Send to Boxjelly.shortcut"

# Everything the share sheet can hand a Shortcut that Boxjelly can store.
INPUT_CLASSES = [
    "WFGenericFileContentItem",
    "WFImageContentItem",
    "WFAVAssetContentItem",
    "WFPDFContentItem",
    "WFURLContentItem",
    "WFSafariWebPageContentItem",
    "WFArticleContentItem",
    "WFStringContentItem",
    "WFRichTextContentItem",
]


def text(value: str) -> dict:
    return {
        "Value": {"string": value, "attachmentsByRange": {}},
        "WFSerializationType": "WFTextTokenString",
    }


def variable(name: str) -> dict:
    """A reference to a named variable, such as Box or the loop's Repeat Item."""
    return {
        "Value": {"Type": "Variable", "VariableName": name},
        "WFSerializationType": "WFTextTokenAttachment",
    }


def set_box(value: dict) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.setvariable",
        "WFWorkflowActionParameters": {"WFVariableName": "Box", "WFInput": value},
    }


def build(origin: str) -> dict:
    start, post, loop = (str(uuid.uuid4()).upper() for _ in range(3))
    return {
        "WFWorkflowClientVersion": "2302.0.4",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        # A purple tile with the share glyph.
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 2071128575,
            "WFWorkflowIconGlyphNumber": 59511,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowTypes": ["ActionExtension"],
        "WFWorkflowInputContentItemClasses": INPUT_CLASSES,
        "WFWorkflowHasShortcutInputVariables": True,
        # iOS sends only the first of several items in one form field, so the items go one request each. Box starts
        # as "new", then holds the Worker's last answer, which the next request sends back to add to the same box.
        "WFWorkflowActions": [
            {
                "WFWorkflowActionIdentifier": "is.workflow.actions.gettext",
                "WFWorkflowActionParameters": {"UUID": start, "WFTextActionText": "new"},
            },
            set_box(
                {
                    "Value": {"Type": "ActionOutput", "OutputUUID": start, "OutputName": "Text"},
                    "WFSerializationType": "WFTextTokenAttachment",
                }
            ),
            {
                "WFWorkflowActionIdentifier": "is.workflow.actions.repeat.each",
                "WFWorkflowActionParameters": {
                    "GroupingIdentifier": loop,
                    "WFControlFlowMode": 0,
                    "WFInput": {
                        "Value": {"Type": "ExtensionInput"},
                        "WFSerializationType": "WFTextTokenAttachment",
                    },
                },
            },
            {
                # Get Contents of URL: POST this item, and the box it goes in.
                "WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl",
                "WFWorkflowActionParameters": {
                    "UUID": post,
                    "WFURL": f"{origin}/api/share",
                    "WFHTTPMethod": "POST",
                    "WFHTTPBodyType": "Form",
                    "WFFormValues": {
                        "Value": {
                            "WFDictionaryFieldValueItems": [
                                {
                                    "WFItemType": 5,  # File
                                    "WFKey": text("file"),
                                    # A file field wraps its reference twice; with one layer iOS sends the field empty.
                                    "WFValue": {
                                        "Value": variable("Repeat Item"),
                                        "WFSerializationType": "WFTokenAttachmentParameterState",
                                    },
                                },
                                {
                                    "WFItemType": 0,  # Text
                                    "WFKey": text("box"),
                                    "WFValue": {
                                        "Value": {
                                            "string": "\ufffc",
                                            "attachmentsByRange": {
                                                "{0, 1}": {"Type": "Variable", "VariableName": "Box"}
                                            },
                                        },
                                        "WFSerializationType": "WFTextTokenString",
                                    },
                                },
                            ]
                        },
                        "WFSerializationType": "WFDictionaryFieldValue",
                    },
                },
            },
            set_box(
                {
                    "Value": {"Type": "ActionOutput", "OutputUUID": post, "OutputName": "Contents of URL"},
                    "WFSerializationType": "WFTextTokenAttachment",
                }
            ),
            {
                "WFWorkflowActionIdentifier": "is.workflow.actions.repeat.each",
                "WFWorkflowActionParameters": {"GroupingIdentifier": loop, "WFControlFlowMode": 2},
            },
            {
                # Open URLs: the box's handoff page, or a page explaining what went wrong.
                "WFWorkflowActionIdentifier": "is.workflow.actions.openurl",
                "WFWorkflowActionParameters": {"WFInput": variable("Box")},
            },
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", default="https://box.saifuddm.work")
    parser.add_argument("--unsigned", type=Path, help="write the unsigned plist here and stop")
    args = parser.parse_args()
    shortcut = build(args.origin.rstrip("/"))

    if args.unsigned:
        args.unsigned.write_bytes(plistlib.dumps(shortcut, fmt=plistlib.FMT_BINARY))
        return

    with tempfile.TemporaryDirectory() as tmp:
        unsigned = Path(tmp) / "Send to Boxjelly.shortcut"
        unsigned.write_bytes(plistlib.dumps(shortcut, fmt=plistlib.FMT_BINARY))
        subprocess.run(
            ["shortcuts", "sign", "--mode", "anyone", "--input", unsigned, "--output", OUT],
            check=True,
        )
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
