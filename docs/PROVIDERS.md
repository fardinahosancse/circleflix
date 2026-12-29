# Provider files

A provider connects LocalFlix to a movie server on your local network. Each provider is one JSON file.
It says where the server is and where the names, pictures and videos are in its answers. No code is needed.

CircleFlix is such a file too: [circleflix.json](../src/main/providers/circleflix.json).

## Add one

1. Write the file (see below), or save a copy of an existing one in **Settings › Internet provider**.
2. Choose **Add provider file** and pick it. LocalFlix checks it and names the first mistake it finds.
3. Switch it on. One provider can be on at a time.

Added files are kept in `%APPDATA%\LocalFlix\providers`. You can edit them there; open Settings again to load the change.
Only add files from people you trust: while a provider is on, LocalFlix connects to the servers named in it.

## The simplest file: a server with folders

This is enough for a server that shows its folders as web pages (h5ai, Apache, nginx, lighttpd and similar).

```json
{
  "localflix": 1,
  "id": "my-ftp",
  "name": "My FTP",
  "description": "Movies on the server of my provider",
  "folders": [
    { "name": "Movies", "icon": "film", "items": [
      { "name": "English", "url": "http://172.16.50.4/English%20Movies/" },
      { "name": "Hindi", "url": "http://172.16.50.4/Hindi%20Movies/" }
    ] },
    { "name": "TV series", "icon": "tvSeries", "items": [
      { "name": "All series", "url": "http://172.16.50.4/TV/" }
    ] }
  ]
}
```

## A server with a catalog

If the server's website gets its titles as JSON, describe that API. LocalFlix then also shows posters, search and categories.

```json
{
  "localflix": 1,
  "id": "my-catalog",
  "name": "My catalog",
  "images": "http://media.example.lan/posters/",
  "videos": "http://media.example.lan/files/",
  "api": {
    "base": "http://api.example.lan/v1",
    "home": { "url": "/home", "rows": [{ "name": "Popular", "list": "popular" }] },
    "categories": { "url": "/categories", "list": "data", "id": "id", "name": "name", "children": "sub" },
    "titles": {
      "category": "/titles?cat={category}&page={page}&size={limit}",
      "subcategory": "/titles?cat={category}&sub={sub}&page={page}&size={limit}",
      "search": "/titles?q={search}&page={page}&size={limit}",
      "list": "data.items",
      "total": "data.total"
    },
    "title": { "url": "/titles/{id}", "item": "data" }
  },
  "fields": {
    "id": "id",
    "name": ["name_en", "name"],
    "poster": "poster",
    "year": "year",
    "description": "plot",
    "type": { "from": "kind", "movie": ["movie"], "series": ["show"] },
    "video": "file",
    "seasons": "seasons",
    "seasonName": "name",
    "episodes": "episodes",
    "episodeName": "name",
    "episodeVideo": "file"
  }
}
```

## All fields

A **path** says where a value is: `data.items` means `items` inside `data`; `list.0.name` takes the first entry.
A list of paths, `["name_en", "name"]`, uses the first one that has a value.
An **address** starts with `/` (added to `api.base`) or with `http://` or `https://`.

| Field | Meaning |
|---|---|
| `localflix` | Always `1`: the version of this format. Required |
| `id` | 2 to 40 small letters, digits or dashes. Adding a file with the same id updates it. Required |
| `name`, `description` | Shown in Settings and the menu. `name` is required |
| `hosts` | More server names this provider may use. Sub-domains are included. Servers in `api.base`, `images`, `videos` and `folders` are allowed already |
| `images`, `videos` | Start of picture and video addresses, if the server sends only the last part |
| `folders` | Groups of folders: `name`, optional `icon`, and `items` with `name` and `url` |
| `browse` | Optional groups on the Browse page: `name`, `icon` and the category ids in `categories`. Without it all categories are shown |
| `shelves` | Category ids for the menu entries `movies` and `series` |

Icons: `film`, `tv`, `tvSeries`, `globe`, `award`, `trophy`, `sparkle`, `music`, `folder`, `star`.

### `api`

| Field | Meaning |
|---|---|
| `base` | Start of all API addresses. Required |
| `firstPage` | `1` (normal) or `0`, if the server counts pages from zero |
| `home` | Start page. `rows`: `name`, the path of its `list`, and `ranked: true` for a chart that is shown as a numbered top 10. `categoryRows`: paths `list`, `id`, `name`, `titles`, for rows the server chooses itself |
| `categories` | `url` and the paths `list`, `id`, `name`, `children` |
| `titles` | Addresses `category`, `subcategory`, `search`, and the paths `list`, `pages` (number of pages) and `total` (number of titles). Leave out what the server does not have. Required |
| `title` | Address of one title, with `{id}`, and the path `item` if the title is not the whole answer. Required |
| `folders` | Folder list sent by the server: `url` and the paths `list`, `name`, `link`, `children`. `only` keeps the groups with these names |

In addresses of `titles` you can use `{page}`, `{limit}`, `{offset}`, `{category}`, `{sub}` and `{search}`.

### `fields`

Paths inside one title: `id`, `name`, `fullName`, `poster`, `thumb`, `year`, `quality`, `length`, `description`, `rating`, `genres`, `categories`.
`id` and `name` are required.

- `type` tells movies and series apart: `from` is the path, `movie` and `series` list the values. Titles with another value are hidden. Without `type`, a title that has seasons or episodes is a series.
- `video` is the path of a movie's video.
- `seasons`, `seasonName`, `episodes`: the episodes of a series. Leave out `seasons` if the title has only one list of episodes.
- `episodeName` and `episodeVideo` are paths inside one episode.

## Limits

- Servers must answer over http or https without a login. Folders on a pure `ftp://` server cannot be listed; a single `ftp://` video plays with **Open**.
- The API must answer simple GET requests with JSON.
- Files can be up to 256 KB.
