#!/usr/bin/env python3
"""
Safe 1-Click Prefilled Reddit Launch Helper for Spotlight Bazaar.
Opens each subreddit's prefilled Submit page one at a time and copies the raw
human-written post body to your clipboard so you only pick Flair and click Post.
"""

import argparse
import shutil
import subprocess
import sys
import urllib.parse
import webbrowser
from dataclasses import dataclass
from typing import List


@dataclass
class SubredditPost:
    subreddit: str
    category: str
    title: str
    body_template: str
    note: str = ""


BODY_BUSINESS = """yo guys, i built a free site called spotlightbazaar.in for local shops, studios & freelancers in india.

basically u can claim a 3d plot at ur real address on an india map for free, put ur services/rates/deals & customers can msg u directly on whatsapp (no middleman or commission).

if u log in regularly and update ur plot, u get coins to upgrade ur 3d building (l1 to l3) which pushes ur visibility higher across the india map.

its literally day 1 rn (only 1 shop live in guwahati so far). built it from scratch so if u try claiming a plot, pls drop any bugs u see or features u want me to add for ur business.
{insta_line}
link: https://spotlightbazaar.in"""


BODY_LOCAL_GUWAHATI = """hey folks, built a free 3d map of india called spotlightbazaar.in and starting day 1 from guwahati itself.

if u run a cafe, shop, studio or freelance in ghy/assam, u can claim a free 3d plot at ur real address. people browsing the map can check ur rates/deals and ping u directly on whatsapp, zero cut. logging in regularly also lets u upgrade ur 3d building for more visibility.

just launched today so its super early - try listing ur place and let me know any bugs or things i should fix/add.
{insta_line}
site: https://spotlightbazaar.in"""


BODY_BUILDER_FEEDBACK = """just launched day 1 of spotlightbazaar.in - a free 3d interactive map of india (next.js + maplibre + three.js + supabase) where local shops & solo studios can build a custom 3d storefront at their real address and get direct whatsapp leads.

also added a simple loop where owners log in, earn coins and upgrade their 3d plot level for better pan-india visibility.

super early rn (just 1 listing live in guwahati), so would appreciate honest roasts, bug reports (esp mobile/3d view) or feature ideas.
{insta_line}
https://spotlightbazaar.in"""


POSTS: List[SubredditPost] = [
    SubredditPost(
        subreddit="SmallBusinessIndia",
        category="Indian Small Business",
        title="built a free 3d map where indian local shops can list at their real address & get whatsapp leads (spotlightbazaar.in)",
        body_template=BODY_BUSINESS,
        note="Pick Showcase / Resource flair if asked.",
    ),
    SubredditPost(
        subreddit="guwahati",
        category="Local Launch City",
        title="made a free 3d business map starting from guwahati - local shops & freelancers can list for free",
        body_template=BODY_LOCAL_GUWAHATI,
        note="Keep replies chill & local.",
    ),
    SubredditPost(
        subreddit="assam",
        category="Regional India",
        title="built a free 3d map for assam/india shops & studios to showcase online w/o paying apps",
        body_template=BODY_LOCAL_GUWAHATI,
    ),
    SubredditPost(
        subreddit="StartUpIndia",
        category="Indian Startups",
        title="day 1 launch: built a free 3d business map of india so local shops get direct whatsapp inquiries",
        body_template=BODY_BUSINESS,
        note="Check Showcase / Feedback flair.",
    ),
    SubredditPost(
        subreddit="IndianEntrepreneur",
        category="Entrepreneurs",
        title="made a 100% free 3d storefront map for indian small businesses (day 1, need feedback & bug reports)",
        body_template=BODY_BUSINESS,
    ),
    SubredditPost(
        subreddit="IndiaBusiness",
        category="Indian Business",
        title="built a free 3d map for indian shops & service providers to get direct whatsapp leads",
        body_template=BODY_BUSINESS,
    ),
    SubredditPost(
        subreddit="FreelanceIndia",
        category="Freelancers & Studios",
        title="freelancers & studios: made a free 3d map where u can put ur rates & whatsapp link at ur real city",
        body_template=BODY_BUSINESS,
    ),
    SubredditPost(
        subreddit="SideProject",
        category="Indie Launch & Feedback",
        title="day 1: built a free 3d interactive business map of india (next.js + three.js) - roast it / report bugs",
        body_template=BODY_BUILDER_FEEDBACK,
    ),
    SubredditPost(
        subreddit="indianstartups",
        category="Startup Feedback",
        title="day 1 of spotlightbazaar.in - free 3d map for indian local businesses, looking for early users & feedback",
        body_template=BODY_BUSINESS,
    ),
    SubredditPost(
        subreddit="developersIndia",
        category="Tech & UX Feedback",
        title="built a free 3d india map for local businesses using maplibre + three.js - need bug reports & ux feedback",
        body_template=BODY_BUILDER_FEEDBACK,
        note="Post on Showoff Saturday / Showcase flair per sub rules.",
    ),
    SubredditPost(
        subreddit="EntrepreneurRideAlong",
        category="Build in Public",
        title="day 1: built a free 3d business map for local shops in india to get whatsapp leads without middlemen",
        body_template=BODY_BUSINESS,
    ),
    SubredditPost(
        subreddit="RoastMyStartup",
        category="UX Roast",
        title="roast my day 1 site: free 3d business map of india for local shops (spotlightbazaar.in)",
        body_template=BODY_BUILDER_FEEDBACK,
    ),
]


def format_body(template: str, insta_url: str) -> str:
    clean_insta = insta_url.strip()
    insta_line = f"\nlaunch reel: {clean_insta}" if clean_insta else ""
    return template.format(insta_line=insta_line)


def copy_to_clipboard(text: str) -> str:
    for cmd in (["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
        exe = shutil.which(cmd[0])
        if exe:
            try:
                subprocess.run(cmd, input=text.encode("utf-8"), check=True)
                return cmd[0]
            except Exception:
                pass
    return "none"


def build_submit_url(subreddit: str, title: str, body: str) -> str:
    params = urllib.parse.urlencode({
        "type": "TEXT",
        "title": title,
        "text": body,
    })
    return f"https://www.reddit.com/r/{subreddit}/submit?{params}"


def open_url(url: str) -> None:
    if shutil.which("xdg-open"):
        subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        webbrowser.open_new_tab(url)


DEFAULT_INSTA_URL = "https://www.instagram.com/reel/DgZzhADSusD/"


def main() -> int:
    parser = argparse.ArgumentParser(description="Safe 1-click raw Reddit launch helper")
    parser.add_argument("--insta-url", default=DEFAULT_INSTA_URL, help="Instagram reel/post URL to include in the post")
    parser.add_argument("--dry-run", action="store_true", help="Print all targets and preview without opening browser")
    args = parser.parse_args()

    insta_url = args.insta_url.strip()

    print(f"\nSpotlight Bazaar Raw Reddit Helper ({len(POSTS)} subreddits)")
    if insta_url:
        print(f"Insta link included: {insta_url}")
    print("Tip: Space out posts slightly & pick required Flair on each tab.\n")

    if args.dry_run:
        for idx, p in enumerate(POSTS, 1):
            body = format_body(p.body_template, insta_url or "https://instagram.com/reel/YOUR_REEL_ID")
            url = build_submit_url(p.subreddit, p.title, body)
            print(f"[{idx:02d}/{len(POSTS)}] r/{p.subreddit} ({p.category})")
            print(f"   Title: {p.title}")
            print(f"   URL len: {len(url)} chars")
        print("\nSample body:\n" + "-" * 50)
        print(format_body(POSTS[0].body_template, insta_url or "https://instagram.com/reel/YOUR_REEL_ID"))
        return 0

    for idx, p in enumerate(POSTS, 1):
        body = format_body(p.body_template, insta_url)
        print("-" * 70)
        print(f"[{idx:02d}/{len(POSTS)}] r/{p.subreddit}  [{p.category}]")
        print(f"Title: {p.title}")
        if p.note:
            print(f"Note : {p.note}")

        try:
            choice = input("Press [Enter] to copy body & open tab, [s] to skip, [q] to quit: ").strip().lower()
        except EOFError:
            break

        if choice == "q":
            print("Stopped.")
            break
        if choice == "s":
            print(f"Skipped r/{p.subreddit}.")
            continue

        clip_tool = copy_to_clipboard(body)
        url = build_submit_url(p.subreddit, p.title, body)
        open_url(url)
        if clip_tool != "none":
            print(f"Opened r/{p.subreddit} & copied body to clipboard ({clip_tool}). Paste with Ctrl+V if body is empty.")
        else:
            print(f"Opened r/{p.subreddit} (no clipboard utility found; body prefilled via URL).")

    return 0


if __name__ == "__main__":
    sys.exit(main())
