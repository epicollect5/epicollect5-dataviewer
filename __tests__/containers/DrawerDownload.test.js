import React from 'react';
import { shallow } from 'enzyme';
import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import reducers from 'reducers';
import DrawerDownload from 'containers/DrawerDownload';
import PARAMETERS from 'config/parameters';

//the server sends meta.project_mapping as a compact array ordered by map_index:
//map_index 2 is at list position 1, so the list position is not the map_index.
//Before the change, gapped mappings arrived as an object keyed by map_index:
//{ "0": {...}, "2": {...} }
const PROJECT_MAPPING = [
    { name: 'EC5_AUTO', forms: {}, map_index: 0, is_default: true },
    { name: 'GIS', forms: {}, map_index: 2, is_default: false }
];

const getWrapper = (activeMapping) => {
    const store = createStore(reducers, {
        projectReducer: {
            projectDefinition: {
                project: {
                    slug: 'a-project'
                }
            },
            projectMapping: PROJECT_MAPPING,
            projectStats: {
                form_counts: {}
            }
        },
        navigationReducer: {
            currentFormRef: 'form-1'
        },
        drawerReducer: {
            activeMapping,
            activeTimeframe: PARAMETERS.TIMEFRAME.LIFETIME,
            activeFormat: PARAMETERS.FORMAT_CSV
        }
    }, applyMiddleware(thunk));

    return shallow(<DrawerDownload />, { context: { store } }).dive();
};

describe('(Container) DrawerDownload', () => {

    it('should export the selected mapping by map_index, not by list position', () => {
        //the selected mapping is map_index 2, which sits at list position 1
        const wrapper = getWrapper(PROJECT_MAPPING[1]);
        const downloadUrl = wrapper.instance().getDownloadUrl();

        expect(downloadUrl).toContain('map_index=2');
        expect(downloadUrl).not.toContain('map_index=1');
    });
});
