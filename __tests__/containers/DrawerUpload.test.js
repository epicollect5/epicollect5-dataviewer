jest.mock('axios');

jest.mock('papaparse', () => ({
    parse: (content, config) => {
        config.step({ data: { title: 'a title' }, errors: [], meta: { fields: ['title'] } }, { abort: jest.fn() });
        config.complete();
    }
}));

jest.mock('utils/reverse-entry-parser', () => ({
    getReverseMapping: jest.fn(() => []),
    getReverseAnswers: jest.fn(() => [{ answer: { title: 'a title' }, uuid: 'uuid-1', title: 'a title' }]),
    getEntry: jest.fn(() => ({ entry: true })),
    setEntryJumps: jest.fn((entries) => entries)
}));

import React from 'react';
import { shallow } from 'enzyme';
import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import axios from 'axios';
import reducers from 'reducers';
import DrawerUpload from 'containers/DrawerUpload';

const FORM_REF = 'form-1';

//the server sends meta.project_mapping as a compact array ordered by map_index:
//map_index 2 is at list position 1, so the list position is not the map_index.
//Before the change, gapped mappings arrived as an object keyed by map_index:
//{ "0": {...}, "2": {...} }
const PROJECT_MAPPING = [
    { name: 'EC5_AUTO', forms: { [FORM_REF]: {} }, map_index: 0, is_default: true },
    { name: 'GIS', forms: { [FORM_REF]: {} }, map_index: 2, is_default: false }
];

const getWrapper = () => {
    const store = createStore(reducers, {
        projectReducer: {
            projectDefinition: {
                project: {
                    slug: 'a-project',
                    forms: [{ ref: FORM_REF, inputs: [] }]
                }
            },
            projectExtra: {
                forms: { [FORM_REF]: { branch: {}, group: {} } },
                inputs: {}
            },
            projectMapping: PROJECT_MAPPING,
            projectStats: { structure_last_updated: '1' }
        },
        navigationReducer: {
            hierarchyNavigator: [{ formRef: FORM_REF }],
            currentFormRef: FORM_REF,
            currentBranchRef: null,
            currentBranchOwnerUuid: null
        },
        drawerReducer: {
            //the selected mapping is map_index 2, at list position 1
            activeMapping: PROJECT_MAPPING[1]
        }
    }, applyMiddleware(thunk));

    return shallow(<DrawerUpload />, { context: { store } }).dive();
};

describe('(Container) DrawerUpload', () => {

    beforeEach(() => {
        axios.get.mockReset();
        axios.get.mockReturnValue(Promise.resolve({ data: { data: { headers: ['title'] } } }));

        //the csv is read as text: run the onload callback straight away
        const fileReader = {
            onload: null,
            readAsText: jest.fn(() => {
                fileReader.onload({ target: { result: 'title\na title' } });
            })
        };

        global.FileReader = jest.fn(() => fileReader);
    });

    it('should pick the mapping by map_index, not by list position', () => {
        const wrapper = getWrapper();

        //would throw before the fix, as projectMapping[2] is undefined on the compact array
        wrapper.instance().handleFileChange({ name: 'entries.csv' });

        const endpoint = axios.get.mock.calls[0][0];

        expect(endpoint).toContain('map_index=2');
        expect(endpoint).not.toContain('map_index=1');
    });
});
